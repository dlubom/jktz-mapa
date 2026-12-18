import './style.css';
import {MapController} from './map.ts';
import {assignModelColors} from './model-colors.ts';
import {BASEMAPS,basemapDefinition} from './basemaps.ts';
import {mountCatalogSearch} from './search.ts';
import {planFitPadding} from './map-layout.ts';
import {resolveDescriptions,renderDescription,renderDescriptionSources} from './descriptions.ts';
import {escapeHtml as e,readCatalog,readJson,normalize,formatCoordinate} from './catalog.ts';
import type {Catalog,ModelEntry,ObjectDetail,PlanEntry,SourceRecord,Measurement} from './types.ts';

const app=document.querySelector<HTMLDivElement>('#app')!;
const $=<T extends HTMLElement=HTMLElement>(selector:string)=>document.querySelector<T>(selector)!;
const labels:Record<string,string>={source:'Źródło',source_ref:'Identyfikator źródłowy',observed_at:'Data obserwacji',observed_date:'Data pomiaru / obserwacji',source_date:'Data źródła',method:'Metoda',device:'Urządzenie',verification_status:'Weryfikacja',verified_by:'Zweryfikował(a)',verified_at:'Data weryfikacji',horizontal_accuracy_m:'Dokładność pozioma [m]',vertical_accuracy_m:'Dokładność pionowa [m]',elevation_m:'Wysokość [m]',elevation_datum:'Układ wysokości',elevation_source:'Źródło wysokości',notes:'Uwagi',created_by:'Autor wpisu / importu',created_at:'Utworzono wpis',reason:'Uzasadnienie',mode:'Tryb wyboru Best',measurement_id:'Identyfikator pomiaru',author:'Opracowanie',publisher:'Wydawca',page:'Strona publikacji',license:'Licencja planu',x_1992:'X — północ [m]',y_1992:'Y — wschód [m]',lat:'Szerokość WGS84',lon:'Długość WGS84',tags_json:'Tagi źródłowe'};
const orientationLabel=(status?:string)=>status==='unverified'?'Orientacja niezweryfikowana':status==='unknown'?'Orientacja nieznana':status==='verified'?'Orientacja zweryfikowana':`Orientacja: ${status||'brak informacji'}`;
const display=(v:unknown)=>v===null||v===undefined||v===''?'Nie podano':typeof v==='object'?JSON.stringify(v):String(v);
const record=(data:SourceRecord,keys:string[])=>`<dl class="facts">${keys.map(k=>`<div><dt>${e(labels[k]||k)}</dt><dd>${e(display(data[k]))}</dd></div>`).join('')}</dl>`;
const raw=(data:unknown,label='Wszystkie pola źródłowe')=>`<details class="raw"><summary>${label}</summary><pre>${e(JSON.stringify(data,null,2))}</pre></details>`;
const link=(url:unknown,label:unknown)=>typeof url==='string'&&(/^https?:\/\//.test(url)||/^data\/[a-z0-9-]+\.json$/.test(url))?`<a href="${e(url)}" target="_blank" rel="noopener noreferrer">${e(label)} ↗</a>`:e(label);
let catalog:Catalog,controller:MapController,detailAbort:AbortController|undefined,planAbort:AbortController|undefined;
let planLimit=40,toolLayoutFrame:number|undefined;
let searchUI:ReturnType<typeof mountCatalogSearch>|undefined;
const basemapOptions=BASEMAPS.map(base=>`<option value="${e(base.id)}">${e(base.label)}</option>`).join('');
function syncBasemapInfo(name:string){
  const base=basemapDefinition(name);
  $('#basemap-info').textContent=base.description;
  $('#geology-info').hidden=!base.legendUrl;
  $('#quick-basemap-legend').hidden=!base.legendUrl;
  if(base.legendUrl)for(const id of ['geology-legend','quick-basemap-legend'])$<HTMLAnchorElement>(`#${id}`).href=base.legendUrl;
}

function collapseForMap(){
  if(innerWidth<=700){$('#sidebar').classList.add('collapsed');$('#panel-toggle').setAttribute('aria-expanded','false');controller.map.updateSize();}
}
function planPadding(){
  const map=$('#map').getBoundingClientRect(),tools=$('#plan-tools');
  return planFitPadding(map.top,tools.hidden?null:tools.getBoundingClientRect().bottom);
}
function syncPlanTools(){
  const plan=catalog.plans.find(p=>p.id===controller.plans.focusId),tools=$('#plan-tools');
  tools.hidden=!plan||!controller.plans.enabled;
  const compact=$('#map').clientHeight<420,settings=$<HTMLDetailsElement>('#plan-tool-settings');
  if(tools.dataset.compact!==String(compact)||tools.dataset.focus!==(plan?.id||''))settings.open=!compact;
  tools.dataset.compact=String(compact);tools.dataset.focus=plan?.id||'';
  if(plan){
    $('#active-plan-name').textContent=plan.name;
    $('#active-plan-orientation').textContent=orientationLabel(plan.orientationStatus);
    const opacity=Math.round((controller.plans.opacity.get(plan.id)??.75)*100);
    $<HTMLInputElement>('#active-plan-opacity').value=String(opacity);
    $('#active-plan-opacity-value').textContent=`${opacity}%`;
    $('#plan-solo').setAttribute('aria-pressed',String(controller.plans.isolated));
    $('#plan-solo').textContent=controller.plans.isolated?'Pokaż pozostałe':'Tylko ten plan';
  }
  const offset=tools.hidden?62:Math.ceil(tools.getBoundingClientRect().bottom-$('#map').getBoundingClientRect().top+8);
  $('.map-area').style.setProperty('--message-top',`${offset}px`);
}
function schedulePlanTools(){
  if(toolLayoutFrame!==undefined)return;
  toolLayoutFrame=requestAnimationFrame(()=>{toolLayoutFrame=undefined;syncPlanTools();});
}
function setBasemap(name:string){
  $<HTMLSelectElement>('#basemap').value=name;$<HTMLSelectElement>('#quick-basemap').value=name;
  controller.setBasemap(name);syncBasemapInfo(name);
  $<HTMLInputElement>('#basemap-opacity').dispatchEvent(new Event('input'));
}
function setPlanOpacity(id:string,value:number){controller.plans.opacity.set(id,value/100);syncPlanControls();syncPlanTools();controller.plans.refresh();}

function tab(id:string){
  document.querySelectorAll<HTMLElement>('[data-panel]').forEach(el=>el.hidden=el.dataset.panel!==id);
  document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(el=>{el.setAttribute('aria-selected',String(el.dataset.tab===id));});
  $('#sidebar').classList.remove('collapsed');$('#panel-toggle').setAttribute('aria-expanded','true');controller?.map.updateSize();
}
function report(message:string,kind:string){if(kind==='basemap'){for(const id of ['basemap-status','quick-basemap-status']){const status=$(`#${id}`);if(status.textContent!==message)status.textContent=message;}schedulePlanTools();return;}const messageKind=kind==='refresh'?'data':kind;const element=$(`#${messageKind}-message`);if(messageKind==='data')$('#refresh-map').hidden=kind!=='refresh'||!message;if(element){element.hidden=!message;element.querySelector('.message-text')!.textContent=message;}}
function planStatus(){if(!controller)return;const stats=controller.plans.pool.stats;$('#plan-status').textContent=!controller.plans.enabled?'Plany wyłączone':stats.failed?'Niektóre obrazy planów są niedostępne.':stats.loading?`Wczytywanie planów… ${stats.loading} pobrań`:controller.plans.active.length?`${controller.plans.active.length} planów w widoku${controller.plans.reduced?' · lżejszy podgląd (limit pamięci)':''}`:'Przybliż mapę, aby zobaczyć plany, lub wybierz „Pokaż cały plan”.';$('#retry-plans').hidden=!stats.failed;syncPlanTools();}
function setModelFocus(model?:ModelEntry){
  const previous=controller.modelFocusId;
  controller.setModelFocus(model?.id);
  const label=model?`Wyróżniony ciąg · ${model.name}`:'';
  $('#model-focus').hidden=!model;
  $('#model-focus-name').textContent=label;
  if(previous!==model?.id)$('#model-focus-announcement').textContent=label||'Zakończono wyróżnienie ciągu.';
}

function clearSelection(){
  detailAbort?.abort();
  setModelFocus();
  controller.selectedId=null;controller.best.changed();
}
function choose(ids:string[]){
  if(ids.length===1){void openObject(ids[0],false);return;}
  clearSelection();
  tab('object');$('#object-panel').innerHTML=`<p class="eyebrow">W TYM MIEJSCU</p><h2>Wybierz obiekt</h2><div class="result-list">${ids.map(id=>{const o=catalog.objects.find(o=>o.id===id);return `<button class="result" data-object="${e(id)}"><strong>${e(o?.name||id)}</strong><span>${e(id)}</span></button>`;}).join('')}</div>`;
}
function planCard(p:PlanEntry){const checked=!controller.plans.hidden.has(p.id),opacity=Math.round((controller.plans.opacity.get(p.id)??.75)*100);return `<article class="plan-card" data-plan-card="${e(p.id)}"><div class="plan-heading"><label><input type="checkbox" data-plan-toggle="${e(p.id)}" ${checked?'checked':''}><strong>${e(p.name)}</strong></label><span class="mono">${e(p.id)}</span></div><p class="muted">${e(orientationLabel(p.orientationStatus))}${!p.objectIds.length?' · brak jawnego powiązania z obiektem GPS':''}</p><div class="button-row"><button data-plan-fit="${e(p.id)}">Pokaż cały plan</button><button class="text-button" data-plan-info="${e(p.id)}">Pochodzenie</button></div><div class="opacity-row"><label>Krycie <output>${opacity}%</output><input aria-label="Krycie planu ${e(p.name)}" type="range" min="0" max="100" value="${opacity}" data-plan-opacity="${e(p.id)}"></label><button data-plan-order="${e(p.id)}" data-direction="1" title="Przenieś wyżej" aria-label="Plan ${e(p.name)} wyżej">↑</button><button data-plan-order="${e(p.id)}" data-direction="-1" title="Przenieś niżej" aria-label="Plan ${e(p.name)} niżej">↓</button></div></article>`;}
function syncPlanControls(){
  document.querySelectorAll<HTMLInputElement>('[data-plan-toggle]').forEach(el=>el.checked=!controller.plans.hidden.has(el.dataset.planToggle!));
  document.querySelectorAll<HTMLInputElement>('[data-plan-opacity]').forEach(el=>{el.value=String(Math.round((controller.plans.opacity.get(el.dataset.planOpacity!)??.75)*100));el.parentElement!.querySelector('output')!.textContent=`${el.value}%`;});
}
function renderPlans(){
  const focused=document.activeElement instanceof HTMLElement&&$('#plan-list').contains(document.activeElement)?document.activeElement:undefined;
  const selector=focused?.matches('[data-plan-order]')?`[data-plan-order="${CSS.escape(focused.dataset.planOrder!)}"][data-direction="${focused.dataset.direction}"]`:undefined;
  const q=normalize($<HTMLInputElement>('#plan-search').value);
  const list=catalog.plans.filter(p=>normalize(`${p.name} ${p.id} ${p.sourceCaveId||''}`).includes(q));
  const ordered=[...list].sort((a,b)=>controller.plans.order.indexOf(b.id)-controller.plans.order.indexOf(a.id));
  $('#plan-list').innerHTML=ordered.slice(0,planLimit).map(planCard).join('')||'<p>Brak planów pasujących do wyszukiwania.</p>';
  $('#plan-count').textContent=`${list.length} planów · wyżej na liście = wyżej na mapie`;
  $('#more-plans').hidden=list.length<=planLimit;syncPlanControls();if(selector)document.querySelector<HTMLElement>(`#plan-list ${selector}`)?.focus({preventScroll:true});
}
function measurement(m:Measurement){return `<details class="measurement" ${m.role==='best'?'open':''}><summary><span class="badge ${m.role}">${m.role==='best'?'Best':m.role==='rejected'?'Odrzucony':'Pozostały'}</span><strong>${e(m.source||'Nieznane źródło')}</strong><span>${e(m.observed_at||m.observed_date||m.source_date||'Brak daty')} · ${e(m.id)}</span></summary><p class="coordinate">${m.coordinate?e(formatCoordinate(m.coordinate)):'Brak współrzędnych'}</p>${m.role!=='best'&&m.differenceM!==null?`<p>Różnica pozioma względem Best: <strong>${Number(m.differenceM).toLocaleString('pl-PL',{maximumFractionDigits:2})} m</strong></p>`:''}${record(m,['verification_status','horizontal_accuracy_m','vertical_accuracy_m','method','device','source_ref','elevation_m','elevation_datum','elevation_source','observed_at','observed_date','source_date','verified_by','notes','created_by'])}${raw(m)}</details>`;}
async function openObject(id:string,zoom=true){
  const o=catalog.objects.find(o=>o.id===id);if(!o)return;
  detailAbort?.abort();detailAbort=new AbortController();const signal=detailAbort.signal;
  setModelFocus();controller.plans.endFocus();controller.select(id,zoom);tab('object');searchUI?.close();
  $('#object-panel').innerHTML=`<p class="eyebrow">OBIEKT ${e(id)}</p><h2>${e(o.name)}</h2><p role="status">Wczytywanie informacji o jaskini…</p>`;
  history.replaceState(null,'',`#obiekt=${encodeURIComponent(id)}`);
  try{
    const detail=await readJson<ObjectDetail>(o.detailUrl,signal);if(signal.aborted)return;
    const descriptions=resolveDescriptions(o.caveId,detail.caveExternalRefs);
    const plans=o.planIds.map(id=>catalog.plans.find(p=>p.id===id)).filter((p):p is PlanEntry=>!!p);
    const models=o.modelIds.map(id=>catalog.models.find(m=>m.id===id)).filter(m=>!!m);
    const planAction=plans.length===1?`<button class="primary-action" data-plan-fit="${e(plans[0].id)}">Pokaż plan</button>`:plans.length?`<button class="primary-action" data-object-section="object-plans">Wybierz plan (${plans.length})</button>`:'';
    const modelAction=models.length===1?`<button data-model-fit="${e(models[0].id)}">Pokaż ciąg</button>`:models.length?`<button data-object-section="object-models">Wybierz ciąg (${models.length})</button>`:'';
    const accuracy=o.best.horizontalAccuracy;
    $('#object-panel').innerHTML=`<p class="eyebrow">LOKALIZACJA · ${e(id)}</p><h2>${e(o.name)}</h2><div id="object-primary-actions" class="button-row">${o.coordinate?'<button id="center-object">Pokaż lokalizację</button>':''}${planAction}${modelAction}</div>${renderDescription(descriptions)}${o.caveName&&o.caveName!==o.name||o.systemName?`<p class="muted">${[o.caveName!==o.name?o.caveName:undefined,o.systemName].filter(Boolean).map(e).join(' · ')}</p>`:''}${o.coordinate?`<p class="coordinate">${e(formatCoordinate(o.coordinate))}</p><p class="muted">${typeof accuracy==='number'&&Number.isFinite(accuracy)?`Dokładność pozioma według źródła: ${accuracy.toLocaleString('pl-PL')} m.`:'Dokładność lokalizacji nie jest określona w źródle.'}</p>`:'<p class="hint">Brak lokalizacji w tej migawce.</p>'}<button id="copy-link" class="text-button">Kopiuj odnośnik</button><section id="object-plans" tabindex="-1"><h3>Plany jaskini <span class="count">${plans.length}</span></h3>${plans.length?plans.map(planCard).join(''):'<p class="muted">Brak jawnego powiązania z planem. Cały katalog jest w zakładce Plany.</p>'}</section><section id="object-models" tabindex="-1"><h3>Ciągi pomiarowe</h3>${models.length?models.map(m=>`<button data-model-fit="${e(m.id)}">${e(m.name)}</button>`).join(''):'<p class="muted">Brak jawnego powiązania z ciągiem.</p>'}</section><details id="object-diagnostics" class="diagnostics"><summary>Dane i diagnostyka <span class="count">${detail.measurements.length} pomiarów</span></summary><section><h3>Wybrana pozycja Best</h3><p class="hint">Best to wybór katalogu. Nie oznacza automatycznie pomiaru GNSS ani znanej dokładności.</p>${record(detail.best,['mode','measurement_id','reason'])}</section><section><h3>Historia pomiarów <span class="count">${detail.measurements.length}</span></h3><p class="muted">Wszystkie pomiary tej migawki, także odrzucone. Różnica pozycji nie jest miarą dokładności.</p>${detail.measurements.map(measurement).join('')}</section></details><section><h3>Identyfikatory i źródła</h3>${renderDescriptionSources(descriptions,[...detail.externalRefs,...detail.caveExternalRefs])}${raw({descriptions,object:detail.object,cave:detail.cave,relations:detail.relations,attachments:detail.attachments,externalRefs:detail.externalRefs,caveExternalRefs:detail.caveExternalRefs},'Metadane obiektu, relacje i załączniki')}</section>`;
    document.querySelector<HTMLButtonElement>('#center-object')?.addEventListener('click',()=>{setModelFocus();controller.plans.endFocus();controller.best.setVisible(true);$<HTMLInputElement>('#layer-best').checked=true;controller.select(id);collapseForMap();$('#map').focus({preventScroll:true});});
    syncPlanControls();$('.panel-scroll').scrollTop=0;
    $('#copy-link').onclick=async()=>{try{await navigator.clipboard.writeText(location.href);$('#copy-link').textContent='Skopiowano';}catch{$('#copy-link').textContent='Odnośnik jest w pasku adresu';}};
  }catch(error){if(!signal.aborted)$('#object-panel').innerHTML=`<h2>${e(o.name)}</h2><p role="alert">${e(error)}</p><button data-object="${e(id)}">Spróbuj ponownie</button>`;}
}
async function openCave(id:string){
  const cave=catalog.caves.find(c=>c.id===id);if(!cave)return;
  clearSelection();detailAbort=new AbortController();const signal=detailAbort.signal;
  controller.plans.endFocus();tab('object');searchUI?.close();
  history.replaceState(null,'',`#jaskinia=${encodeURIComponent(id)}`);
  $('#object-panel').innerHTML=`<h2>${e(cave.name)}</h2><p role="status">Wczytywanie jaskini…</p>`;
  try{const data=await readJson<{cave:SourceRecord;externalRefs:SourceRecord[]}>(cave.detailUrl,signal);if(signal.aborted)return;
    const descriptions=resolveDescriptions(id,data.externalRefs);
    $('#object-panel').innerHTML=`<p class="eyebrow">JASKINIA · ${e(id)}</p><h2>${e(cave.name)}</h2>${renderDescription(descriptions)}<p class="muted">${e(cave.systemName||'')}</p><h3>Otwory i lokalizacje</h3>${cave.objectIds.length?cave.objectIds.map(id=>`<button class="result" data-object="${e(id)}"><strong>${e(catalog.objects.find(o=>o.id===id)?.name||id)}</strong><span>${e(id)}</span></button>`).join(''):'<p class="hint">Brak jawnie przypisanego obiektu w tej migawce. Rekord katalogowy nie jest dodatkowym punktem na mapie.</p>'}${record(data.cave,['notes'])}<section><h3>Identyfikatory i źródła</h3>${renderDescriptionSources(descriptions,data.externalRefs)}${raw({...data,descriptions},'Metadane jaskini i źródła')}</section>`;
  }catch(error){if(!signal.aborted)$('#object-panel').innerHTML=`<p role="alert">${e(error)}</p><button data-cave="${e(id)}">Spróbuj ponownie</button>`;}
}

async function planInfo(id:string){
  const plan=catalog.plans.find(p=>p.id===id)!;planAbort?.abort();planAbort=new AbortController();const signal=planAbort.signal;
  tab('plans');const target=$('#plan-info');target.hidden=false;target.innerHTML=`<h2>${e(plan.name)}</h2><p role="status">Wczytywanie pochodzenia planu…</p>`;target.scrollIntoView({block:'nearest'});
  try{const data=await readJson<SourceRecord>(plan.detailUrl,signal);if(signal.aborted)return;
    const meta=(data.meta||{}) as SourceRecord,source=(data.source||{}) as SourceRecord,document=(source.document||{}) as SourceRecord,drawing=(source.drawing||{}) as SourceRecord,orientation=(meta.orientation||{}) as SourceRecord;
    target.innerHTML=`<div class="section-heading"><h2>${e(plan.name)}</h2><button id="close-plan-info" aria-label="Zamknij pochodzenie planu">×</button></div><p class="badge">${e(orientationLabel(plan.orientationStatus))}</p><p>${e(orientation.uncertainty_reason||'')}</p><h3>Rysunek i pochodzenie</h3><p>${document.url?link(document.url,document.title):'Brak dodatkowego odnośnika do publikacji w metadanych planu.'}</p>${record({author:drawing.compilation,publisher:document.publisher,page:document.page,license:source.license||meta.license,notes:drawing.note},['author','publisher','page','license','notes'])}<p class="muted">Rozdzielczość źródła: ${plan.nativeResolution.toLocaleString('pl-PL',{maximumFractionDigits:4})} m/piksel. EPSG:2180.</p>${((data.sourceFiles||[]) as SourceRecord[]).map(f=>`<p>${link(f.url,f.path)}</p>`).join('')}<p class="hint">Plan zachowuje georeferencję źródła. Nie jest przesuwany do aktualnego Best.</p>${raw(data,'Pochodzenie, transformacja i metadane planu')}<p>${link(catalog.sources.find(s=>s.key==='geo')?.url||'https://github.com/dlubom/Georeferencer/releases','Wydanie Georeferencera')}</p>`;
    $('#close-plan-info').onclick=()=>target.hidden=true;
  }catch(error){if(!signal.aborted)target.innerHTML=`<p role="alert">${e(error)}</p><button data-plan-info="${e(id)}">Spróbuj ponownie</button>`;}
}
async function start(){
  const catalogUrl=document.querySelector<HTMLMetaElement>('meta[name="jktz-catalog"]')?.content;
  try{catalog=await readCatalog(catalogUrl);if(catalog.schemaVersion!==1||catalog.crs!=='EPSG:2180')throw new Error('Nieobsługiwana wersja katalogu.');}
  catch(error){app.innerHTML=`<div class="startup-error"><h1>Nie udało się wczytać mapy</h1><p>${e(error)}</p><button onclick="location.reload()">Spróbuj ponownie</button></div>`;return;}
  const modelColors=assignModelColors(catalog.models);
  app.innerHTML=`<header class="topbar"><a class="brand" href="./" aria-label="JKTZ — mapa jaskiń, strona początkowa"><span class="brand-symbol">◈</span><span>JKTZ <b>Mapa jaskiń</b><small>TATRY ZACHODNIE</small></span></a><div class="header-meta"><span class="live-dot"></span> ${catalog.objects.length.toLocaleString('pl-PL')} obiektów <span class="header-separator">/</span> ${catalog.plans.length} planów</div><button id="extent" class="text-button">Cały obszar ↗</button></header><main><aside id="sidebar" aria-label="Panel mapy"><button id="panel-toggle" aria-expanded="true">Panel mapy <span>⌄</span></button><div class="sidebar-body"><div class="search-wrap"><label for="search" class="sr-only">Szukaj obiektu, nazwy lub identyfikatora</label><span aria-hidden="true">⌕</span><input type="search" id="search" placeholder="Jaskinia, nazwa lub identyfikator…" autocomplete="off" aria-controls="search-results"><kbd>/</kbd></div><div id="search-results" class="search-results" hidden aria-live="polite"></div><nav class="tabs" aria-label="Zawartość panelu" role="tablist">${[['object','Obiekt'],['layers','Warstwy'],['plans','Plany'],['sources','Źródła']].map(([id,label])=>`<button role="tab" aria-selected="${id==='layers'}" data-tab="${id}">${label}</button>`).join('')}</nav><div class="panel-scroll"><div data-panel="object" id="object-panel" hidden><div class="empty-state"><span>⌖</span><h2>Znajdź swoją jaskinię</h2><p>Wpisz nazwę albo wybierz punkt na mapie. Zobaczysz lokalizację, dostępne plany i ciągi pomiarowe.</p></div></div><div data-panel="layers"><p class="eyebrow">TWOJA MAPA</p><h2>Warstwy i podkład</h2><section><h3>Podkład mapy</h3><label class="sr-only" for="basemap">Podkład mapy</label><select id="basemap" aria-describedby="basemap-status basemap-info">${basemapOptions}</select><p id="basemap-status" class="basemap-status" role="status"></p><label class="range-label" for="basemap-opacity">Krycie podkładu <output id="base-opacity-value">100%</output></label><input id="basemap-opacity" type="range" min="0" max="100" value="100"><p id="basemap-info" class="muted"></p><p id="geology-info" class="muted" hidden>SMGT 1:10 000 pojawia się po przybliżeniu. Zakryta uwzględnia osady powierzchniowe, odkryta pokazuje podłoże skalne. <a id="geology-legend" target="_blank" rel="noopener noreferrer">Legenda wydzieleń PIG-PIB ↗</a></p></section><section><h3>Na mapie</h3>${[['best','Lokalizacje jaskiń','green'],['models','Ciągi pomiarowe','line'],['plans','Plany jaskiń','plan']].map(([id,label,color])=>`<label class="layer-row"><input id="layer-${id}" type="checkbox" checked><span class="legend ${color}"></span><span>${label}</span></label>`).join('')}<label class="layer-row"><input id="all-names" type="checkbox"><span>Pokaż wszystkie nazwy</span></label><p class="hint">Nachodzące nazwy są ukrywane; wszystkie punkty pozostają widoczne. Przybliż mapę, aby zobaczyć więcej nazw. Wybrany obiekt zawsze ma etykietę.</p></section><details id="layer-diagnostics" class="diagnostics"><summary>Dane i diagnostyka</summary><p class="muted">Pomiary źródłowe i ich różnice względem pozycji wybranej w katalogu (Best).</p>${[['other','Pozostałe pomiary','blue'],['rejected','Pomiary odrzucone','red'],['differences','Różnice względem Best','orange']].map(([id,label,color])=>`<label class="layer-row"><input id="layer-${id}" type="checkbox"><span class="legend ${color}"></span><span>${label}</span></label>`).join('')}</details><div id="model-focus" hidden><p id="model-focus-name" class="muted"></p><button id="clear-model-focus" class="text-button">Zakończ wyróżnienie ciągu</button></div><details><summary>Poszczególne ciągi pomiarowe (${catalog.models.length})</summary><div class="model-list">${catalog.models.map(m=>`<label class="layer-row"><input type="checkbox" checked data-model-toggle="${e(m.id)}"><span class="model-swatch" style="--model-color:${modelColors.get(m.id)}" aria-hidden="true"></span><span>${e(m.name)}</span></label>`).join('')}</div></details></div><div data-panel="plans" hidden><p class="eyebrow">KATALOG PLANÓW</p><h2>Plany i nakładanie</h2><p class="muted">Plany pojawiają się po przybliżeniu. Wybór całości wczytuje lekki podgląd. Białe tło pochodzi ze skanu.</p><label class="sr-only" for="plan-search">Szukaj planu</label><input type="search" id="plan-search" placeholder="Nazwa lub ID planu…"><p id="plan-count" class="muted"></p><div id="plan-info" hidden></div><div id="plan-list"></div><button id="more-plans">Pokaż kolejne plany</button></div><div data-panel="sources" hidden><p class="eyebrow">POCHODZENIE DANYCH</p><h2>Jedna mapa, trzy źródła</h2><p class="muted">Migawka z ${e(new Date(catalog.generatedAt).toLocaleDateString('pl-PL'))}. Dane nie są zmieniane podczas oglądania mapy.</p>${catalog.sources.map(s=>`<article class="source-card"><h3>${link(s.url,s.repository.split('/').at(-1))}</h3><span class="badge">${e(s.tag)}</span><p class="mono">Commit ${e(s.commit.slice(0,12))}</p><p class="muted">${s.licenses?.length?s.licenses.map(l=>link(l.url,`Licencja: ${l.name}`)).join(' · '):'Brak deklaracji licencji w pobranych metadanych.'}</p></article>`).join('')}<section><h3>Jak czytać mapę</h3><p>Best to pozycja wybrana przez katalog GPS. Ciągi i plany zachowują położenie własnego wydania — mogą różnić się od aktualnego Best.</p><p>Historia zawiera dostępne rekordy pomiarów, nie historię wszystkich edycji katalogu. Brak powiązania lub nieznana dokładność pozostają jawne.</p><p>Widok, skala i współrzędne: <strong>PL-1992 / EPSG:2180</strong>. X oznacza północ, Y wschód.</p><p>Prawa i autorstwo planów wynikają z metadanych konkretnego planu. Brak deklaracji nie oznacza licencji otwartej.</p>${link('data/inputs.json','Przypięcia źródeł')} · ${link('data/build-report.json','Raport przygotowania danych')}</section></div></div><footer class="sidebar-footer">Jaskiniowy Kataster Tatr Zachodnich <span>2D</span></footer></div></aside><section class="map-area" aria-label="Mapa jaskiń"><div id="map" tabindex="0" aria-label="Mapa w układzie EPSG:2180. Strzałki przesuwają, plus i minus zmieniają skalę."></div><div class="map-label">PL-1992 <span>EPSG:2180</span></div><div id="plan-tools" class="plan-tools" role="region" aria-label="Sterowanie planem" hidden><div class="plan-tools-heading"><div><strong id="active-plan-name"></strong><p id="active-plan-orientation" class="muted"></p></div><button id="close-plan-tools" aria-label="Zakończ oglądanie planu" title="Zakończ oglądanie planu">×</button></div><details id="plan-tool-settings" open><summary id="plan-tools-toggle">Podkład, krycie i widok</summary><div class="plan-tool-fields"><label class="quick-basemap-label" for="quick-basemap">Podkład przy planie</label><select id="quick-basemap" aria-describedby="quick-basemap-status">${basemapOptions}</select><p id="quick-basemap-status" class="basemap-status" role="status"></p><a id="quick-basemap-legend" class="quick-legend" target="_blank" rel="noopener noreferrer" hidden>Legenda wydzieleń PIG-PIB ↗</a><label class="range-label" for="active-plan-opacity">Krycie planu <output id="active-plan-opacity-value">75%</output></label><input id="active-plan-opacity" type="range" min="0" max="100" value="75"><div class="button-row"><button id="active-plan-fit">Cały plan</button><button id="plan-solo" aria-pressed="false">Tylko ten plan</button></div></div></details></div><div class="map-messages"><div id="tpn-message" class="message" hidden role="status"><span class="message-text"></span><button id="retry-tpn">Spróbuj ponownie</button></div><div id="data-message" class="message" hidden role="status"><span class="message-text"></span><button id="refresh-map" hidden>Odśwież mapę</button><button id="dismiss-message" aria-label="Zamknij komunikat">×</button></div></div><div id="model-focus-announcement" class="sr-only" role="status"></div><div class="map-footer"><div id="plan-status" role="status"></div><button id="retry-plans" hidden>Ponów plany</button><div id="coordinates"></div></div></section></main>`;
  controller=new MapController(catalog,choose,c=>$('#coordinates').textContent=formatCoordinate(c),report,planStatus,modelColors);
  controller.plans.fitPadding=planPadding;syncBasemapInfo('rgb_2020');
  new ResizeObserver(()=>{controller.map.updateSize();schedulePlanTools();}).observe($('#map'));
  new ResizeObserver(schedulePlanTools).observe($('#plan-tools'));
  $('#clear-model-focus').onclick=()=>{setModelFocus();$('#layer-models').focus();};
  $('#extent').onclick=()=>{setModelFocus();controller.fit();};$('#retry-tpn').onclick=()=>controller.retryBasemap();$('#dismiss-message').onclick=()=>report('','data');$('#refresh-map').onclick=()=>location.reload();$('#retry-plans').onclick=()=>controller.plans.pool.retry();
  $('#panel-toggle').onclick=()=>{const collapsed=$('#sidebar').classList.toggle('collapsed');$('#panel-toggle').setAttribute('aria-expanded',String(!collapsed));setTimeout(()=>controller.map.updateSize(),230);};
  document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(el=>el.onclick=()=>tab(el.dataset.tab!));
  const search=$<HTMLInputElement>('#search');
  searchUI=mountCatalogSearch(catalog,search,$('#search-results'),id=>void openObject(id),id=>void openCave(id));
  document.addEventListener('keydown',event=>{if(event.key==='/'&&!['INPUT','TEXTAREA','SELECT'].includes((event.target as HTMLElement).tagName)){event.preventDefault();$('#sidebar').classList.remove('collapsed');$('#panel-toggle').setAttribute('aria-expanded','true');controller.map.updateSize();search.focus();}});
  for(const id of ['basemap','quick-basemap'])$<HTMLSelectElement>(`#${id}`).onchange=event=>setBasemap((event.target as HTMLSelectElement).value);
  $<HTMLInputElement>('#active-plan-opacity').oninput=event=>{if(controller.plans.focusId)setPlanOpacity(controller.plans.focusId,Number((event.target as HTMLInputElement).value));};
  $('#active-plan-fit').onclick=()=>{const plan=catalog.plans.find(p=>p.id===controller.plans.focusId);if(plan){collapseForMap();if($('#plan-tools').dataset.compact==='true'){$<HTMLDetailsElement>('#plan-tool-settings').open=false;$('#plan-tools-toggle').focus({preventScroll:true});}controller.plans.fit(plan);}};
  $('#plan-solo').onclick=()=>controller.plans.setIsolation(!controller.plans.isolated);
  $('#close-plan-tools').onclick=()=>{controller.plans.endFocus();$('#map').focus({preventScroll:true});};
  $<HTMLInputElement>('#basemap-opacity').oninput=event=>{const value=Number((event.target as HTMLInputElement).value)/100;$('#base-opacity-value').textContent=`${Math.round(value*100)}%`;controller.setBasemapOpacity(value);};
  $<HTMLInputElement>('#all-names').onchange=event=>controller.setAllNames((event.target as HTMLInputElement).checked);
  $<HTMLInputElement>('#layer-best').onchange=event=>controller.best.setVisible((event.target as HTMLInputElement).checked);
  for(const role of ['other','rejected'] as const)$<HTMLInputElement>(`#layer-${role}`).onchange=event=>void controller.toggleMeasurements(role,(event.target as HTMLInputElement).checked);
  $<HTMLInputElement>('#layer-differences').onchange=event=>void controller.toggleDifferences((event.target as HTMLInputElement).checked);
  $<HTMLInputElement>('#layer-models').onchange=event=>{controller.modelsEnabled=(event.target as HTMLInputElement).checked;if(!controller.modelsEnabled)setModelFocus();controller.updateModels();};
  $<HTMLInputElement>('#layer-plans').onchange=event=>{controller.plans.enabled=(event.target as HTMLInputElement).checked;if(!controller.plans.enabled)controller.plans.endFocus();controller.plans.refresh();};
  $<HTMLInputElement>('#plan-search').oninput=()=>{planLimit=40;renderPlans();};$('#more-plans').onclick=()=>{planLimit+=40;renderPlans();};
  app.addEventListener('click',event=>{const button=(event.target as HTMLElement).closest<HTMLElement>('button');if(!button)return;const d=button.dataset;
    if(d.object)void openObject(d.object);
    if(d.cave)void openCave(d.cave);
    if(d.objectSection){const section=$(`#${d.objectSection}`);section.scrollIntoView({block:'start'});section.focus({preventScroll:true});}
    if(d.planFit){setModelFocus();const plan=catalog.plans.find(p=>p.id===d.planFit)!;collapseForMap();controller.plans.show(plan);$<HTMLInputElement>('#layer-plans').checked=true;renderPlans();$($('#plan-tools').dataset.compact==='true'?'#plan-tools-toggle':'#active-plan-fit').focus({preventScroll:true});}
    if(d.planInfo)void planInfo(d.planInfo);
    if(d.planOrder){controller.plans.move(d.planOrder,Number(d.direction));renderPlans();}
    if(d.modelFit){const model=catalog.models.find(m=>m.id===d.modelFit)!;controller.plans.endFocus();controller.modelsEnabled=true;controller.hiddenModels.delete(model.id);setModelFocus(model);$<HTMLInputElement>('#layer-models').checked=true;document.querySelectorAll<HTMLInputElement>('[data-model-toggle]').forEach(el=>el.checked=!controller.hiddenModels.has(el.dataset.modelToggle!));collapseForMap();controller.map.getView().cancelAnimations();controller.map.getView().fit(model.extent,{padding:planPadding(),duration:250});controller.updateModels();$('#map').focus({preventScroll:true});}
  });
  app.addEventListener('change',event=>{const input=event.target as HTMLInputElement;if(input.dataset.planToggle){controller.plans.toggle(input.dataset.planToggle,input.checked);syncPlanControls();}if(input.dataset.modelToggle){if(input.checked)controller.hiddenModels.delete(input.dataset.modelToggle);else{controller.hiddenModels.add(input.dataset.modelToggle);if(controller.modelFocusId===input.dataset.modelToggle)setModelFocus();}controller.updateModels();}});
  app.addEventListener('input',event=>{const input=event.target as HTMLInputElement;if(input.dataset.planOpacity){setPlanOpacity(input.dataset.planOpacity,Number(input.value));}});
  renderPlans();planStatus();
  addEventListener('pagehide',event=>{if(!event.persisted){if(toolLayoutFrame!==undefined)cancelAnimationFrame(toolLayoutFrame);detailAbort?.abort();planAbort?.abort();searchUI?.destroy();controller.dispose();}});
  const emptyState=$('#object-panel .empty-state');
  function openLink(){
    const params=new URLSearchParams(location.hash.slice(1));
    const id=params.get('obiekt');
    const object=id&&catalog.objects.find(o=>o.id===id||o.legacyId===id);
    if(object){void openObject(object.id);return;}
    const caveId=params.get('jaskinia');
    if(caveId&&catalog.caves.some(c=>c.id===caveId)){void openCave(caveId);return;}
    clearSelection();controller.plans.endFocus();searchUI?.close();
    $('#object-panel').replaceChildren(emptyState);
    tab('layers');
  }
  addEventListener('hashchange',openLink);
  if(location.hash)openLink();
}
void start();
