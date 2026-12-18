# Mapa jaskiń Tatr Zachodnich

**[Otwórz mapę →](https://dlubom.github.io/jktz-mapa/)**

Statyczna mapa z polskim interfejsem w układzie PL-1992 (EPSG:2180): wyszukiwanie
obiektów, dostępna historia pomiarów, ciągi jaskiniowe i nakładanie planów
na podkłady TPN, geologiczne PIG-PIB lub OpenStreetMap. Zbudowana w TypeScript i OpenLayers.

## Zobacz mapę

**Cały obszar** — rozmieszczenie obiektów w Tatrach Zachodnich na podkładzie OpenStreetMap.

![Widok całego obszaru mapy z pozycjami Best i panelem warstw](docs/screenshots/caly-obszar.png)

**Okolice Jaskini Miętusiej** — pozycje obiektów i ciągi JKTZ na ortofotomapie TPN z 2020 roku.

![Jaskinia Miętusia i sąsiednie obiekty na ortofotomapie TPN](docs/screenshots/mietusia-ortofotomapa.png)

**Piwnica Miętusia** — szczegół planu przy kryciu 75% na odkrytej mapie geologicznej Tatr PIG-PIB.

![Plan Piwnicy Miętusiej na podkładzie geologicznym z panelem sterowania kryciem](docs/screenshots/piwnica-mietusia-geologia.png)

Zrzuty z [publicznej mapy](https://dlubom.github.io/jktz-mapa/).
Autorstwo podkładów jest widoczne na ilustracjach; pochodzenie i autorstwo planów
można sprawdzić w mapie przyciskiem „Pochodzenie”.

## Dane

Mapa łączy pełne katalogi z wydań trzech projektów:

- [Jaskiniowy Kataster Tatr Zachodnich](https://github.com/dlubom/Jaskiniowy-Kataster-Tatr-Zachodnich) — ciągi pomiarowe.
- [GPS Kataster Obiektów Tatr](https://github.com/dlubom/gps-kataster-obiektow-tatr) — obiekty, pomiary i pozycje Best.
- [Georeferencer](https://github.com/dlubom/Georeferencer) — georeferencjonowane plany.

Wersje, pochodzenie i niepewności danych są dostępne w mapie.
Best oznacza pozycję wybraną w katalogu, nie deklarację dokładności.

Otwory mają stałe ID `O-…`, niezależne od sektora. Wyszukiwarka przyjmuje
też dawne ID, a zapisany link `#obiekt=DZI-0004` otwiera Dziurę i zmienia
adres na `#obiekt=O-0211`. Build pobiera `config/object-id-migration.csv`
z commita KOT przypiętego w `inputs.json` i sprawdza SHA-256 tabeli.
Starsze przypięcia ze schematem danych 1 zachowują oryginalne ID.

Podkłady geologiczne to [Szczegółowa Mapa Geologiczna Tatr 1:10 000](https://baza.pgi.gov.pl/cbdg/geoportal/uslugi/gis)
w wariantach zakrytym i odkrytym. Pojawiają się po przybliżeniu; legenda
jest dostępna przy wyborze podkładu. Poza pokryciem usługi widoczny jest OSM.

## Rozwój

Instrukcje uruchomienia, testów i publikacji: [AGENTS.md](AGENTS.md).
Publikacja na GitHub Pages jest uruchamiana ręcznie przez GitHub Actions.
Zmiany przechodzą przez PR. [Paczki ZIP i strona testowa wybranego PR](docs/PR_PREVIEW.md)
umożliwiają odbiór przed scaleniem.

## Odnośniki do opisów jaskiń

„Opis jaskini ↗” otwiera potwierdzony opis w nowej karcie. Wyjątki URL są w
[słowniku mapy](src/data/cave-descriptions.json), pozostałe wersje i referencje PIG
w źródłach. Brak linku nie oznacza nieobecności jaskini w PIG.
