<div align="center">

<img src="https://raw.githubusercontent.com/MT-SW/MT_SW_INTEGRATION/main/.github/logo.svg" alt="MT_SW" width="128">

# MT_SW_INTEGRATION

**Sieć LoRa mesh w Home Assistant · LoRa mesh in Home Assistant**

[![Wersja](https://badgen.net/github/release/MT-SW/MT_SW_INTEGRATION/stable?label=wersja&color=F5C839)](https://github.com/MT-SW/MT_SW_INTEGRATION/releases)
[![Marketplace](https://img.shields.io/badge/Marketplace-Custom-41BDF5)](#pl-install)
[![Home Assistant](https://img.shields.io/badge/Home%20Assistant-2024.11%2B-18BCF2?logo=homeassistant&logoColor=white)](#pl-install)
[![Licencja](https://img.shields.io/badge/licencja-MIT-2C2D3C)](LICENSE)
[![Ko-fi](https://img.shields.io/badge/Ko--fi-wesprzyj-FF5E5B?logo=ko-fi&logoColor=white)](https://ko-fi.com/spontanicznemajsterkowanie)

[🇵🇱 **Po polsku**](#pl) · [🇬🇧 **English**](#en)

</div>

---

<a id="pl"></a>

# 🇵🇱 Po polsku

**MT_SW_INTEGRATION** łączy radio LoRa z Home Assistantem. Rozwijana dla sieci mesh Świętokrzyskie. Oprócz encji i usług ma własny panel w pasku bocznym, działający jak aplikacja MT_SW na telefonie, obsługę funkcji firmware MT_SW oraz własny klient webowy MT_SW.

> **❗ Ważne**
>
> To **niezależny projekt**. Nie jest związany z Meshtastic LLC i nie jest przez tę firmę wspierany. Licencje: [sekcja Licencja](#pl-license).

**Spis treści:** [Co potrafi](#pl-features) · [Instalacja](#pl-install) · [Wesprzyj projekt](#pl-support) · [Licencja](#pl-license) · [Podziękowania](#pl-credits) · [Lista zmian](CHANGELOG.md)

<a id="pl-features"></a>

## ✨ Co potrafi

| | Obszar | W skrócie |
|---|---|---|
| 📟 | [**Panel w pasku bocznym**](#pl-panel) | radio, wiadomości, węzły i ustawienia radia |
| 🗺️ | [**Mapa i teren**](#pl-map) | pozycje, trasy, planer łącza, panorama, anteny |
| ❤️ | [**Zdrowie sieci**](#pl-health) | ocena węzłów, wykresy, grupy, eksport |
| 🔍 | [**Sniffer**](#pl-sniffer) | podgląd pakietów z radia i MQTT |
| 🏠 | [**Home Assistant**](#pl-ha) | encje, usługi, automatyzacje, obszary |
| 🔌 | [**Dodatki**](#pl-extras) | klient webowy, proxy TCP, funkcje MT_SW_FW |
| 🛠️ | [**Poprawki**](#pl-fixes) | stabilność i naprawione błędy |

Integracja składa się z dwóch niezależnych części: **panelu** i **zbierania danych** (encji). Możesz włączyć obie albo jedną — zobacz [tryb pracy](#pl-install).

Panel ma wygląd w stylu aplikacji MT_SW: te same barwy, karty węzłów w ich kolorach, a na telefonie zakładki na dole. Lista węzłów: bramka pierwsza, potem ulubione i ostatnio słyszane; na szerokim ekranie szczegóły wybranego węzła są obok listy. Zdrowie sieci i menu ustawień są ułożone jak w aplikacji.

<a id="pl-panel"></a>

### 📟 Panel w pasku bocznym

Działa jak aplikacja na telefonie, po polsku i angielsku. Widzą go tylko administratorzy.
- Węzły: strażnik węzła — gdy wybrany węzeł milczy dłużej niż ustawiony czas, panel to pokazuje i wysyła zdarzenie `meshtastic_node_silence` do automatyzacji; godziny ciszy i przycisk testowy. W szczegółach węzła wykres jego dostępności z 24 godz. do 30 dni.

- Raport tygodniowy sieci (Ustawienia → Funkcje MT_SW → Raport tygodniowy, domyślnie wyłączony): ile węzłów było słychać w 7 dni, ile jest aktywnych i ile znanych — powiadomienie i zdarzenie `meshtastic_network_report`.
- Węzły: szybkie komendy `/ping`, `/hello` i `/test` w szczegółach węzła (prywatnie, po wymianie kluczy).

- Węzły: prywatna notatka o węźle (wyszukiwarka listy też ją przeszukuje) i ręczne dodanie węzła do radia po ID.
- Ustawienia → Bezpieczeństwo: kolor węzła — szukanie nowego klucza w wybranym kolorze i zapis do radia (firmware 2.8+).

- Udostępnianie kanałów (Ustawienia → Kanały) i kontaktu (szczegóły węzła): kod QR i link w formacie aplikacji, tworzone lokalnie.
- Węzły: kreski skoków, dodatkowa linia z odczytami pod nazwą na liście oraz korekta wzmocnienia LNA (własnego radia w Ustawienia → LoRa, szumu innego węzła w jego szczegółach). W szczegółach węzła można też odwrócić znak prądu i wskazanie zasilanie/bateria (tylko wyświetlanie). Te przełączniki, filtry, sortowanie, wybory na wykresach, warstwy mapy, moje anteny i podobne ustawienia wyglądu zapisują się w Home Assistancie, więc są takie same na każdym urządzeniu.

<details>
<summary><b>Radio i wiadomości</b></summary>

- **Radio:** karta każdej bramki — połączenie, model, rola, firmware, czas pracy, bateria, napięcie, obciążenie kanału i czas nadawania, poziom szumu, liczniki pakietów, węzły online i łącznie, wykresy oraz tabela kanałów. Ostatnie statystyki są pamiętane po restarcie do następnego pakietu od węzła. Tu też jest wyrzutnia wbudowanego klienta WWW
- **Wiadomości:** kanały i wiadomości bezpośrednie, wysyłanie, historia zapisywana w Home Assistancie, status doręczenia z tymi samymi tekstami co w aplikacji MT_SW („Wysyłanie...”, „Dostarczono do sieci mesh”, „Przekazane, niepotwierdzone przez odbiorcę”, „Dostarczono do odbiorcy” oraz pełne opisy błędów routingu); wiadomość bez potwierdzenia po 5 minutach zmienia się w błąd „Upłynął limit czasu”. Długie wiadomości (do 1400 bajtów, licznik w bajtach) są dzielone na pakiety w tym samym formacie co w aplikacji (`[xx i/n] …`, odstęp 2,5 s), a odbierane części składają się w jedną wiadomość. Dół dymka wygląda jak w aplikacji: w odebranej wiadomości przy połączeniu bezpośrednim widać SNR i RSSI, a po skokach liczbę skoków z kreskami i plakietkę przekaźnika („przez”); pod własną wiadomością jest ikona i stan w kolorze. Szczegóły wiadomości pokazują trasę, przekaźnik, przez który doleciała, poziom sygnału (SNR i RSSI), podpis XEdDSA, a dla wysłanych także przekaźniki, które ją usłyszały. Linki w wiadomościach są klikalne, a linki do obrazków mogą pokazywać podgląd pod tekstem (jak w aplikacji). Obrazki ładują się od razu w pełnej rozdzielczości, tak jak w aplikacji jest jeden tryb. Automatyczne ładowanie jest domyślnie włączone i wyłącza się je w Ustawieniach → Funkcje MT_SW → Wiadomości i kanały („Automatycznie ładuj obrazki z linków w czacie”, ustawienie wspólne dla wszystkich przeglądarek), a wtedy obrazek ładuje się po kliknięciu „Załaduj obrazek”. Kliknięcie miniatury otwiera zdjęcie na pełnym ekranie z powiększaniem. Przycisk „+” obok pola pisania wysyła zdjęcie: po potwierdzeniu trafia ono przez Home Assistanta na publiczny serwer catbox.moe (bez konta i klucza), a w wiadomości leci sam link, który u odbiorcy pokazuje się jako podgląd. Wiadomości zaległe, odesłane przez węzeł Store & Forward, trafiają do rozmowy z dopiskiem „zaległa” (sposób dekodowania wg [meshtastic/home-assistant](https://github.com/meshtastic/home-assistant), MIT).
- **Czaty jak w aplikacji:** karty kanałów i rozmów z ostatnią wiadomością; na telefonie najpierw lista, potem rozmowa z ikonami wyszukiwania, wyciszenia i menu u góry.
- **Nieprzeczytane:** liczba w kółku przy kanale, rozmowie i na zakładce „Wiadomości” (wyciszone też). Rozmowa otwiera się na linii „Nowe wiadomości poniżej”, a wiadomości stają się przeczytane, gdy je zobaczysz. Stan jest wspólny dla wszystkich przeglądarek.
- **Pisanie i czytanie:** przycisk „na dół”, daty w rozmowie, **pogrubienie**, *kursywa*, przekreślenie, kod i linki (pasek nad polem), oznaczanie węzłów przez „@”, „Szkic” na liście.
- **Gesty i zaznaczanie:** przesunięcie dymka to odpowiedź, „Wybierz” zaznacza wiele wiadomości, przy czytaniu starszych nowe czekają pod pigułką „Nowe poniżej”.
- **Reakcje:** pod wiadomością widać reakcje emoji z licznikiem; kliknięcie dymka otwiera pasek z przyciskiem menu, wyborem emoji i ostatnio używanymi.
- **Menu wiadomości** (trzy kropki na pasku reakcji): odpowiedz z cytatem, kopiuj (także bez HTTPS i na iPhonie), ponów wysyłanie nieudanej wiadomości, przekaż do innej rozmowy, szczegóły, usuń.
- **Uzupełnij z sieci** (chmurka w kanale): wiadomości z publicznych stron (MeshView, lorastats.pl, MeshMap, PotatoMesh) lub z bufora MQTT, oznaczone „z internetu”; **Sprawdź w sieci** pokazuje bramki, które odebrały wiadomość. Źródła dodajesz w Ustawienia → Funkcje MT_SW → Wiadomości i kanały; nic nie jest czytane bez kliknięcia.
- **Notatka o kanale** (tylko w panelu) i **czerwona otwarta kłódka**, gdy prywatna wiadomość przyszła zaszyfrowana tylko kluczem kanału.
- **Archiwum i eksport** (Ustawienia → Funkcje MT_SW → Dane, logi i diagnostyka): pliki wiadomości w folderze `mt_sw_archiwum` i pobieranie do pliku. **Odebrane z 24 godz.** (trzy kropki przy kanale) pokazuje wszystko, co ostatnio przyszło.
- **Szybkie odpowiedzi** (trzy kropki przy kanale): dzwonek i szablony wiadomości, które wysyłają się od razu albo dopisują do tekstu.
- **Wyślij później** (zegar obok „Wyślij”): o wybranej godzinie (do 7 dni naprzód) albo, w rozmowie prywatnej, gdy osoba będzie znów słyszana i obecna.
- **SOS** (czerwony przycisk na górnym pasku): przytrzymaj, a wiadomość SOS pójdzie na wybrane kanały i węzły, z pozycją radia podłączonego do HA, w razie potrzeby powtarzana. Odebrane SOS włącza alarm w otwartym panelu (dźwięk po dotknięciu strony) z odpowiedziami „Potwierdzam / Jadę / Wzywam pomoc”. Zdarzenie `meshtastic_sos` (`kind`: `sos` lub `answer`) pozwala wysłać powiadomienie na telefon, gdy panel jest zamknięty. Zgodne z aplikacją MT_SW w obie strony. Po restarcie HA nic nie wysyła się ani nie alarmuje ponownie. **Nie zastępuje numeru 112.**
  Ustawienia jak w aplikacji: osobna treść dla każdego kanału i węzła, powiadomienie o odpowiedzi (w powiadomieniach Home Assistanta), alarm dopiero po drugim SOS, ciche godziny z wyjątkami (według zegara Home Assistanta), syrena / dzwonek / cichy dla wybranych węzłów, automatyczne usuwanie historii i zapis do pliku, przytrzymanie „Dotyk” lub 1–5 s oraz wybór kart, na których widać przycisk SOS.
- **Automatyczne ponawianie** (trzy kropki przy kanale): nieudane wiadomości z ostatniej doby wychodzą ponownie, po jednej, gdy radio usłyszy znów kilka pakietów.
- **Wyciszanie:** rozmowę i kanał wyciszysz z menu pod trzema kropkami, a jedno urządzenie na kanale z menu jego wiadomości; na 1 godzinę, 24 godziny, 2 dni, tydzień, 2 tygodnie, miesiąc albo na zawsze. Wyciszone są oznaczone ikoną. Panel sam nie wysyła powiadomień, więc to oznaczenie — nie zmienia ustawień radia ani automatyzacji.
- **Szukanie w rozmowie:** w menu pod trzema kropkami; trafienia są zaznaczone, Enter i strzałki przechodzą od najnowszego do starszych.

</details>

<details>
<summary><b>Węzły i zdalne zarządzanie</b></summary>

- **Węzły:** lista na żywo, jak w aplikacji — zmiany przychodzą z połączenia z radiem na bieżąco, bez odpytywania, a dodanie do ulubionych, ignorowanie i usunięcie węzła widać od razu po kliknięciu (jeśli radio odrzuci polecenie, zmiana jest cofana). Filtry: ulubione, bezpośrednie, z pozycją, śledzone, bez MQTT, ignorowane i kolumnami: krótka nazwa, nazwa, sygnał, skoki, bateria, czas pracy i ostatnio słyszany. Skoki są odmieniane (1 skok, 2 skoki, 5 skoków) i mają dopisek „via (krótka nazwa)” z przekaźnikiem ostatniego pakietu. SNR i RSSI są w jednej kolumnie i tylko dla połączeń bezpośrednich, bo przy skokach opisują łącze z przekaźnikiem, a nie z samym węzłem Przytrzymanie karty węzła (prawy przycisk myszy na komputerze) otwiera menu jak w aplikacji: wiadomość, ulubione, wyciszenie powiadomień w panelu, trasa, status aktywności, widok sieci (panorama terenu z bramki zwrócona na ten węzeł, gdy ma pozycję), ignorowanie i usunięcie; dla własnego węzła zmiana statusu.
- **Szczegóły węzła:** dane są w kategoriach nazwanych jak w aplikacji na Androida — Informacje o użytkowniku, Śledzenie trasy (z wykresem liczby skoków w obie strony w czasie), Informacje o sąsiadach, Jakość sygnału (wykres poziomu szumu, RSSI, SNR, Wi‑Fi i Bluetooth oraz jedna lista: pakiety słyszane bezpośrednio, statystyki węzła jak w aplikacji — szum, ruch, przekazane i anulowane, udział w odebranych, węzły, czas pracy, błędne — i raporty Wi‑Fi, z zapisem do CSV), Metryka urządzenia, Metryki środowiskowe, jakości powietrza i zasilania, Statystyki hosta (razem z zasobami: CPU, pamięć, dysk, obciążenie), PAX i Pozycjonowanie. Kategorie mają przycisk „Historia”, a te, o które można zapytać węzeł, także „Poproś”. Przycisk historii przy kategorii otwiera w miejscu szczegółów węzła osobny ekran: zakres czasu, wykres, a pod nim jedna przewijana lista wpisów (sąsiedzi i trasy po dotknięciu wpisu pokazują szczegóły i przycisk mapy). Historia pokazuje się na żądanie, jedna kategoria naraz, tylko dla otwartego węzła. Wykresy kategorii łączą kilka odczytów z dwiema osiami, a nazwy pod wykresem włączają i chowają poszczególne linie; środowisko ma zawsze widoczny przełącznik Pogoda / Zasilanie, a zasilanie wybór i nazwy kanałów. Wykresy można przełączyć na pojedyncze. Historia ma zakres do wyboru (1 godz., 1 dzień, 7 dni, 14 dni, 30 dni, wszystkie) i jest trzymana przez 30 dni: dane innych węzłów zapisują się tak, jak przychodzą, a własne radio co 15 minut (do zmiany: co 1, 5, 15, 30 lub 60 minut; odpowiedzi na prośbę o dane zawsze) (jakość sygnału co 5 minut na węzeł). W szczegółach węzła widać minimapę z pozycją i odległością od bramki, a historia pozycji pokazuje ślad na mapie; kliknięcie wpisu na liście zaznacza punkt na trasie. Wpis pozycji pokazuje współrzędne, wysokość, a gdy węzeł je przysyła — satelity, prędkość i kierunek. Na górze szczegółów widać wiadomość statusu, którą węzeł rozgłasza po sieci (moduł Status Message). Poza tym są akcje: wiadomość, ulubiony, ignorowanie, usunięcie węzła z bazy radia oraz diagnostyka na żądanie Wpisy historii wyglądają jak w aplikacji; przy trasach i sąsiadach widać, czy były zlecone ręcznie, przyszły same czy zostały bez odpowiedzi; jakość powietrza pokazuje też AQI, VOC i NOx. Informacje i akcje są ułożone jak w aplikacji: wiersz „Bezpieczeństwo” z kluczami, wyciszanie powiadomień, stan sesji zdalnej, odświeżanie metadanych i wersja oprogramowania węzła. Przy modelu sprzętu jest nasz rysunek urządzenia (dotknięcie pokazuje go na pełnym ekranie, z powiększaniem i przesuwaniem; tam, gdzie mamy opisy pinów i części, pokazuje je przycisk z listą, z uwagą, że są poglądowe), a na liście węzłów jego miniatura; na ekranie aktualizacji firmware jest większy rysunek i nazwa urządzenia, także po ręcznym wyborze modelu (lista urządzeń jak w aplikacji; wybiera się ją przy naszym oprogramowaniu i przy innym urządzeniu); obrazki są w integracji i nic nie jest pobierane z internetu. Dla RAK4631, Heltec V3, T114 i Wio Tracker L1 można wybrać obudowę albo samą płytkę (Funkcje MT_SW → Obrazki urządzeń).
- **Sąsiedzi i trasa:** liczba sąsiadów na karcie węzła otwiera okno z minimapą (tylko ten węzeł i sąsiedzi, linie w kolorze sygnału), listą z SNR i historią zgłoszeń; wyznaczona trasa otwiera się w osobnym oknie.
- **Ostatnio słyszany:** panel zapamiętuje czas każdego pakietu usłyszanego od węzła, także z kanału innego niż główny (radio często nie aktualizuje wtedy swojej bazy), i używa go na liście oraz przy czyszczeniu bazy, więc węzły aktywne na kanale dodatkowym nie mieszają się z naprawdę nieaktywnymi
- **Administracja zdalna (w szczegółach węzła, dla węzłów innych niż bramka):** wszystko idzie przez radio bramki do wybranego węzła, a zdalne zmiany wymagają, żeby bramka miała klucz administratora tego węzła. Panel sam nawiązuje i odnawia sesję administratora (klucz ważny ok. 5 minut). Są tam: ulubione, ignorowanie i dodawanie kontaktu do bazy węzłów danego węzła, sterowanie GPIO (moduł Remote Hardware: stan wysoki/niski i odczyt pinu) oraz pełne ustawienia zdalnego węzła w tym samym oknie co ustawienia bramki (LoRa, kanały, użytkownik, urządzenie, moduły, akcje). Ustawienia czytają się zakładka po zakładce (każda dopiero po otwarciu, jak w aplikacji), więc nie trzeba czekać na całość; odczyt jednej zakładki z dalekiego węzła może potrwać kilka minut. Zmiany LoRa i Bezpieczeństwa oraz wyłączenie i kasowanie wymagają potwierdzenia, bo mogą trwale odciąć węzeł od sieci
- **Szybkie komendy:** w administracji zdalnej węzła przyciski /ping, /hello i /test wysyłają zwykłą wiadomość prywatną do tego węzła.
- Kolory SNR i RSSI jak w aplikacji (dobry – złoty, wystarczający – czerwony, słaby – fioletowy, brak – biały; progi zależne od presetu modemu) w liście węzłów, szczegółach węzła, trasach traceroute, listach sąsiadów i wiadomościach

</details>

<details>
<summary><b>Ustawienia radia</b></summary>

- **Ustawienia:** pełna konfiguracja radia podłączonego do Home Assistanta, w grupach. Konfiguracja radia: LoRa (z pełną listą presetów nazwanych jak w aplikacji oraz opcjami „Ok dla MQTT” i „Zignoruj MQTT”), kanały (z kluczem PSK i udostępnianiem lokalizacji z regulowaną dokładnością, także dokładną), użytkownik i wiadomość statusu. Konfiguracja urządzenia: urządzenie, pozycja (pozycja stała jest czytana z radia, a gdy radio jej chwilowo nie podaje — z ostatniej zapamiętanej pozycji bramki, jak w aplikacji), zasilanie, sieć (WiFi, nadawanie UDP, NTP, syslog), wyświetlacz, Bluetooth, bezpieczeństwo i ekran. Konfiguracja modułów: MQTT (z raportowaniem map), port szeregowy, powiadomienia zewnętrzne, Store & Forward, test zasięgu, telemetria, wiadomości predefiniowane, audio, informacje o sąsiadach, oświetlenie, czujnik detekcji, Paxcounter, zarządzanie ruchem i Meshbeacon (nadawanie i nasłuch, oferowany region, preset i kanał oraz cele nadawania). Zarządzanie (restart, wyłączenie, resety). W „Funkcje MT_SW”: Sniffer (radiowy i MQTT, opis niżej), automatyczne ładowanie obrazków z linków oraz przechowywanie i baza węzłów, czyli zarządzanie danymi zapisanymi przez panel oraz czyszczenie bazy węzłów radia: według czasu nieaktywności i rodzaju węzłów (wszystkie, znane, nieznane), z podglądem tego, co zostanie usunięte, i z opcją automatyczną (co N dni usuwa węzły nieaktywne dłużej niż M dni). Ulubione, ignorowane i śledzone węzły oraz własna bramka nigdy nie są usuwane. Klucze kanałów dostaje domyślnie tylko administrator; przełącznik w „Funkcje MT_SW” → „Wiadomości i kanały” może je udostępnić wszystkim użytkownikom.
- **Ustawienia LoRa:** przy włączonym presecie jest pole „Nadpisanie szybkości kodowania (Coding Rate)” jak w aplikacji — można podnieść szybkość kodowania ponad domyślną presetu (np. 4/5 → 4/8), a „Domyślna dla presetu” zapisuje 0. Firmware stosuje tylko wartość wyższą od presetu (od wersji 2.7.18), więc niższych nie ma w liście (wyjątek: Narrow i Tiny Slow w firmware MT_SW, gdzie można zejść do 4/5)
- **Ustawienia:** wszystkie czasy (nadawanie pozycji i informacji o węźle, telemetria, informacje o sąsiadach, zasilanie, ekran, test zasięgu, czujnik detekcji, Paxcounter, Meshbeacon, raportowanie map) wybiera się z listy („1 godzina”, „2 godziny”…) z tymi samymi wartościami co w aplikacji, także dla zdalnych węzłów; wartość spoza listy jest pokazana jako „Własna” i nie jest zmieniana. Na dole menu Ustawień widać numer wersji (czytany z manifest.json). W ustawieniach LoRa jest pole „Przesunięcie częstotliwości (kHz)” (−1000…1000) jak w aplikacji
- **Czyszczenie bazy węzłów i wysyłka:** nowy rodzaj „Tylko z niezgodnym kluczem” (węzły, których klucz publiczny zmienił się od pierwszego zapamiętanego), ponawianie usuwania węzła, gdy radio (np. przez Bluetooth) chwilowo odrzuci polecenie, informacja o pełnej kolejce radia przy wysyłce wiadomości ostrzeżenie przy potwierdzeniu z błędnym dowodem (możliwa podróbka, firmware 2.8+) oraz podgląd czyszczenia, który podaje, ile pasujących węzłów pominięto jako chronione (ulubione, ignorowane); ręczne czyszczenie usuwa też węzły śledzone w Home Assistant i od razu zdejmuje je ze śledzenia, więc encje znikają bez błędów

</details>

<details>
<summary><b>Aktualizacja radia, odłączanie i logi</b></summary>

- **Firmware (OTA) (Ustawienia → Zaawansowane → Aktualizacja oprogramowania):** aktualizacja firmware radia z ESP32 prosto z panelu, jak w aplikacji. Plik firmware-…-wersja.bin (zwykły, nie „factory”, dokładnie dla Twojej płytki) wysyła się z komputera albo pobiera z adresu https (np. z wydania na GitHubie) i trafia na serwer HA. Aktualizacja idzie przez Wi-Fi (radio musi mieć zapisaną sieć Wi-Fi; adres radia wykrywa się automatycznie albo można go wpisać) albo przez Bluetooth (adres BLE radia; serwer HA musi mieć Bluetooth w zasięgu radia). Panel prosi radio o restart do trybu OTA, wysyła plik z sumą kontrolną SHA-256, pokazuje postęp i na czas aktualizacji odłącza integrację od radia, a potem sama do niego wraca. Radia z nRF52 (RAK4631, T-Echo itp.) aktualizują się przez Bluetooth (Nordic DFU, bootloader Legacy/Adafruit): wybierz „nRF52 (DFU)”, wyślij paczkę DFU (plik …-ota.zip) i podaj adres BLE radia. Panel włącza tryb DFU przez Bluetooth jak aplikacja, wysyła firmware z potwierdzeniami i w razie zerwania łącza ponawia sesję. Bootloader Secure DFU jest rozpoznawany, ale nie jest obsługiwany. Nowe wersje (oryginalne i MT_SW_FIRMWARE) oraz nowe płytki z plików wydań pokazują się same, a domyślnie wybrana jest najnowsza.
- **Układ jak w aplikacji:** wydania stabilne i alpha albo plik lokalny, nasze lub oryginalne; podłączone urządzenie albo inne, które już czeka w trybie aktualizacji; kopia ustawień na serwerze HA z przywracaniem; przy połączeniu innym niż przez sieć także kasowanie po aktualizacji.
- **Odłączenie od radia (w tej samej zakładce):** przyciski 5, 10, 15 i 30 minut. Na wybrany czas integracja zamyka połączenie i go nie wznawia, więc radio jest wolne dla innej aplikacji (np. do aktualizacji OTA telefonem). Po upływie czasu integracja łączy się sama, a „Połącz teraz” kończy odłączenie wcześniej
- **Odłączenie od radia i OTA:** odłączenie na czas działa też wtedy, gdy akurat trwa łączenie (integracja zamyka wtedy łącze zamiast je zostawić), a po upływie czasu sama wraca do radia. OTA kończy się czytelnym błędem, gdy radio nie odpowiada, zamiast wisieć, a każdy etap zapisuje się w logu (wpisy „OTA: …”).
- **Debugowanie (Ustawienia → Zaawansowane → Debugowanie):** dwa osobne logi jak w aplikacji — „Urządzenie” (logi firmware z radia; przez Bluetooth działają z dowolnym firmware, przez Wi-Fi i USB tylko z firmware MT_SW, z przełącznikiem logów debugowania w radiu) i „Integracja” (logi samej integracji). Filtr poziomu, wyszukiwanie, kopiowanie i pobieranie do pliku

</details>

<details>
<summary><b>Pozostałe: język, „Funkcje MT_SW”, wsparcie</b></summary>

- Wszystkie napisy są po polsku (angielski jako zapasowy), a nazwy w Ustawieniach są dopasowane do aplikacji MT_SW na Androida
- Panel ma własny backend WebSocket oraz trwałą historię wiadomości i danych węzłów
- **Ustawienia:** ułożone jak w aplikacji — „Konfiguracja” (Użytkownik, LoRa, Kanały, Bezpieczeństwo, urządzenie, moduły), „Kopia zapasowa i przywracanie”, „Zarządzanie” i „Zaawansowane” (Funkcje MT_SW, aktualizacja oprogramowania, czyszczenie bazy węzłów, debugowanie, sniffer). Na każdym ekranie pola idą w tej samej kolejności co w aplikacji. **Funkcje MT_SW:** Przełączniki (wiadomości i kanały, raport tygodniowy), Wygląd, dane i asystent (dane, logi i diagnostyka), Planowanie sieci, Bezpieczeństwo i obecność (SOS z ustawieniami od razu na stronie, status aktywności), Skróty i Pomoc.
- **Wsparcie i zgłoszenia:** Ustawienia → Funkcje MT_SW → Pomoc. „Wesprzyj projekt” to dobrowolna wpłata dla dewelopera (nick: spontanicznemajsterkowanie), integracja zawsze zostaje darmowa. „Zgłoś błąd lub pomysł” działa jak w aplikacji: opcjonalny opis, opcjonalna paczka z logami integracji (zapisuje się jako plik na Twoim komputerze, sam dołączasz go w grupie) i wybór grupy: Discord, WhatsApp albo Signal. Jest tam też przełącznik zbierania logów debugowania (domyślnie wyłączony); pełny podgląd i zapis logów jest w Ustawienia → Zaawansowane → Debugowanie.
- **Własny branding:** ikona i logo MT_SW w Home Assistancie, w panelu i w kliencie webowym MT_SW, razem z kolorystyką marki

</details>

<a id="pl-map"></a>

### 🗺️ Mapa i teren

Węzły na mapie oraz narzędzia do planowania łączności.

<details>
<summary><b>Mapa i trasy</b></summary>

- **Mapa:** pozycje węzłów, koła precyzji, linie topologii z NeighborInfo (SNR) i grupowanie gęstych etykiet oraz filtr „Węzły z MQTT” do ukrywania węzłów słyszanych przez MQTT. Dostawca kafli jest do wyboru: standardowe OpenStreetMap (jak w aplikacji; w ciemnym motywie przyciemnione), Esri, OpenTopoMap, CARTO, Stadia lub własny adres. Każdy dostawca ma osobny klucz API, zapisywany w Home Assistancie, więc wpisuje się go raz dla wszystkich przeglądarek i aplikacji mobilnej. Nad mapą jest pasek ikon (filtry, styl mapy, warstwy, planer, panorama, anteny, cała sieć); w „Filtruj mapę” wybierzesz ulubione, czas ostatniej aktywności, role i ukrycie nieaktywnych. Na liście stylów mapy można włączyć cieniowanie rzeźby terenu (Esri, domyślnie wyłączone). W szczegółach węzła można poprosić o jakość powietrza, statystyki hosta, PAX i informacje o użytkowniku oraz włączyć powiadomienie o aktywności węzła
- **Wędrówki i badanie sygnału** (przycisk na mapie, dla administratora): nagrywanie trasy z pozycji bramki z zapisem do GPX oraz sygnału słyszanych pakietów jako kolorowe punkty. Ma sens, gdy bramka się przemieszcza; nic nie jest wysyłane.
- **Traceroute na mapie:** przy wyniku traceroute w szczegółach węzła jest przycisk „Pokaż na mapie” (aktywny tylko, gdy wszystkie węzły trasy mają pozycję). Mapa pokazuje wyłącznie węzły trasy; każdy skok to cienka linia ze strzałką na końcu, w kolorze jakości sygnału (progi zależne od presetu modemu) i z wartością SNR w dB wzdłuż linii. Oba kierunki są rysowane osobno, symetrycznie obok siebie
- **Kolory SNR/RSSI:** jakość sygnału (kolor SNR) jest liczona względem presetu modemu bramki odczytanego z jej konfiguracji LoRa, tak jak w aplikacji (wcześniej bez wykonania traceroute obowiązywały progi LongFast, przez co np. SNR -7 przy presecie Narrow był złoty); RSSI wlicza się do oceny tylko razem z poziomem szumu, jak w aplikacji
- Pozycja własnej bramki jest ustalana z kilku źródeł (baza węzłów radia, własne pakiety pozycji, pozycja stała, ostatnia zapamiętana, a gdy radio nie zna jeszcze swojej pozycji — pozycja domowa Home Assistanta), a komenda diagnostyczna pokazuje, skąd pochodzi. Prośba o pozycję własnej bramki jest obsługiwana lokalnie, bez pytania radia

</details>

<details>
<summary><b>Planer łącza, panorama terenu, kalkulator anten</b></summary>

- **Mesh Link Planer (by MT_SW) w zakładce Mapa:** planer łącza i zasięgu jak w aplikacji MT_SW na Androida — punkty A i B, model terenu i propagacja ITM (Longley-Rice), bilans łącza, profil terenu ze strefą Fresnela, zasięg jako raster na mapie z suwakiem krycia i listą warstw (maks. 9), opcjonalne dokładne odwzorowanie terenu z OpenStreetMap (zasięg danych 5–100 km, domyślnie 30 km; zasięg powyżej 10 km jest pobierany kawałkami z paskiem postępu i może potrwać kilka minut, a przy błędzie planer podaje jego przyczynę) oraz eksport CSV, KML, GeoJSON, PNG i PDF
- **Planer:** pobieranie danych z OpenStreetMap przez POST z zapasowymi serwerami, automatyczne ponowienie z mniejszym promieniem i szczegóły techniczne błędu; zapasowy dostęp przez serwer integracji
- **Planer:** duże zasięgi danych o terenie (powyżej 10 km, także 50 i 100 km) są pobierane kawałkami z podziałem ciężkich kawałków, paskiem postępu i cierpliwym czekaniem na zajęty serwer; limit pamięci zapytania po stronie serwera Overpass przywrócony do 256 MiB (zbyt niski dawał fałszywe „out of memory”), osobny komunikat, gdy serwer odmawia, oraz dłuższy limit czasu w serwerze pośredniczącym integracji
- **Filtry mapy:** liczba skoków i odległość od bramki.
- **Punkty i warstwy na mapie:** punkty (waypointy) wysyłane do sieci, pliki KML/KMZ/GeoJSON (zapisane w Home Assistancie), cieniowanie terenu (Esri) i radar pogodowy NOAA (tylko USA).
- **Moje anteny:** zapisane ustawienia kalkulatora (w Home Assistancie).
- **Najlepsze miejsce i porównanie:** Planer szuka miejsca o największym zasięgu (sam teren) i zapamiętuje wyniki łącz do porównania.
- **Trasa i pomiar zasięgu:** z zapisanych pozycji węzła; kolor punktu to siła sygnału, eksport GPX.
- **Kopia konfiguracji radia:** zapis i wczytanie z pliku (Ustawienia → Kopia zapasowa i przywracanie → Import / Eksport konfiguracji).
- **Lista firmware:** nasze MT_SW_FIRMWARE i oryginalne, z kontrolą sumy; przed aktualizacją kopia ustawień.
- **Panorama terenu:** okno na zakładce Mapa pokazuje sylwetkę terenu dookoła bramki (do 60 km) z naniesionymi węzłami: zielone stoją nad grzbietem przed nimi, czerwone są zasłonięte przez teren. Liczy geometrię terenu i krzywiznę Ziemi (współczynnik 4/3) tak jak aplikacja MT_SW_APP. Do wyboru: położenie stacji (domyślnie bramka), wysokości anten, zasięg terenu i węzłów, tylko ulubione, nazwy, kierunek i szerokość widoku; kliknięcie węzła na liście obraca widok w jego stronę. Widok obracasz przeciągając myszką lub palcem, a przybliżasz kółkiem myszy albo dwoma palcami. Dane o terenie: Mapterhorn (to samo źródło co w Planerze).
- **Kalkulator anten:** okno na zakładce Mapa, 13 typów anten (ground plane, dipol, folded, 5/8, J-pole, Slim Jim, collinear, Yagi, Moxon, biquad, helisa, patch, odcinki kabla): wymiary, zysk, impedancja, straty w kablu i złączach, moc wypromieniowana na tle limitów pasm. Matematyka jak w aplikacji MT_SW_APP.

</details>

<a id="pl-health"></a>

### ❤️ Zdrowie sieci

Szybki przegląd, które węzły mają się dobrze, a które nie.

<details>
<summary><b>Szczegóły</b></summary>

- **Ruch w sieci i urządzenia (jak w aplikacji):** w zakładce Ruch i w Podsumowaniu widać, ile pakietów słychać na minutę, godzinę lub dobę (teraz, średnio, ostatnia godzina, dzisiaj, 24 godziny, wybrany okres), wykres tempa, liczniki od uruchomienia urządzenia oraz tendencje według godziny, pory dnia i dnia tygodnia. Podsumowanie ma też „Urządzenia w okresie”: ile ich słychać, nowe i te, które zniknęły, stali bywalcy i goście oraz o jakiej porze są. Osobno dla każdego urządzenia, historia przeżywa restart, liczby są przybliżone, opis pod „i”.
- **Zdrowie sieci:** nowa zakładka z oceną każdego węzła (sygnał SNR, bateria, aktywność, zajętość kanału), kafelkami, rankingami (najlepszy i najsłabszy sygnał, najniższa bateria, najdłuższy czas pracy, najbardziej zajęty kanał, najdłuższa cisza), filtrami, wyszukiwaniem i zapisem wyników do CSV, Markdown, HTML i tekstu. Z tej zakładki można też jednym kliknięciem włączyć albo wyłączyć śledzenie w Home Assistancie (encje) dla ulubionych lub pokazanych węzłów, a w szczegółach węzła jest przycisk „Śledź w Home Assistancie”.
- **Zdrowie sieci jak w aplikacji:** zakładka Zdrowie sieci otwiera się od razu na siedmiu zakładkach (Zasilanie, Sygnał, Eter, Środowisko, Zasoby, Ruch, Sąsiedzi), z listą węzłów z oceną, małym wykresem i wartością, wyszukiwaniem oraz sortowaniem (wg wartości lub ostatnio słyszanych). Po kliknięciu węzła są duże wykresy z zakresem czasu (1 h do wszystkiego) oraz minimum, maksimum i ostatnią wartością. Dotychczasowe podsumowanie (pierścień, rankingi, grupy, eksport) jest ostatnią zakładką „Podsumowanie”. Listy można filtrować: czas aktywności (od 1 h do 30 dni), ulubione (tylko albo bez), odległość w skokach, grupa węzłów, tylko z pozycją, bez MQTT i ukrycie ignorowanych; licznik pokazuje, ile węzłów zostało.
- **Podsumowanie i ikonka „i”:** Podsumowanie pokazuje to samo co w aplikacji (sieć w liczbach, węzły wymagające uwagi, zasilanie, sygnał, eter, ruch, sąsiedzi, wiadomości, rankingi), a pod nim są grupy, tabela i eksport. Ikonka „i” obok SOS zależy od zakładki: w Węzłach objaśnia sygnał, skoki i baterię, w Wiadomościach rozmowy i wysyłanie później, w Zdrowiu sieci kolory ocen; gdzie indziej jej nie ma. Statystyki można trzymać do 60 dni. W metrykach w szczegółach węzła są: informacja z przełącznikami, prośba o nowe dane, zapis CSV i lista odczytów powiązana z wykresem.
- **Grupy węzłów i rozkłady:** w zakładce Zdrowie sieci możesz tworzyć własne grupy węzłów (np. z pokazanych po filtrach), dopisywać i usuwać z nich węzły i wybierać grupę jako filtr. Grupy zapisują się w Home Assistancie i działają razem ze zbiorczym śledzeniem. Doszedł zapis wyników do PDF (okno drukowania).

</details>

<a id="pl-sniffer"></a>

### 🔍 Sniffer

Ustawienia → Zaawansowane → Sniffer: co naprawdę lata w sieci.

<details>
<summary><b>Szczegóły</b></summary>

- **Dwa źródła:** sniffer radiowy (wymaga MT_SW_FW, opis wyżej) i sniffer MQTT, który subskrybuje ten sam broker co moduł MQTT bramki, więc widzi też ruch z innych bram. Sniffer MQTT działa w całości w Home Assistancie, pamięta swoje ustawienie po restarcie i jest sterowany wyłącznie z panelu
- **Log wygląda jak Sniffer Log w aplikacji:** karty pakietów z kolorowym paskiem wg rodzaju, nadawca → odbiorca z krótkimi nazwami, czas z milisekundami, najnowsze na górze, szczegóły po kliknięciu, przycisk „Na żywo” (pauza albo przewinięcie w dół zatrzymuje tylko widok, a przycisk pokazuje „N nowych”)
- **Grupowanie powtórzeń:** ten sam pakiet usłyszany kilka razy — przez własne radio, z różnych bram MQTT albo przez różne przekaźniki — trafia do jednej karty z oznaczeniem „Odebrany N×”. Po rozwinięciu widać każdy odbiór: bramkę, opóźnienie względem pierwszego odbioru, przekaźnik dopasowany do znanych węzłów, liczbę skoków, SNR i RSSI. Grupowanie można wyłączyć
- Odszyfrowywanie jak w firmware, po hashu kanału: kluczami kanałów bramki, publicznych kanałów domyślnych (każdy preset modemu z domyślnym kluczem) oraz kanałów bez szyfrowania, także o nazwach, których bramka nie zna. Tak samo dla radia i MQTT; pakiety z bram, które wysyłają do MQTT bez szyfrowania, pokazują pełną treść. Karta mówi, dzięki któremu kluczowi pakiet odczytano
- Pełna treść pakietu, jak w Panelu Debugowania w aplikacji: tekst, pozycja, NodeInfo, telemetria z wartościami, traceroute z trasą w obie strony i SNR, sąsiedzi, routing, admin, waypoint, OnDemand, raport mapy, Paxcounter, Store & Forward
- Gdy pakietu nie da się odczytać, widać to, co niesie: hash kanału ze znanymi kanałami o tym samym hashu (np. „LongFast — inny klucz”), informację o wiadomości prywatnej PKI (także o prywatnych wiadomościach do innych węzłów, których nie odczyta nikt poza odbiorcą), rozmiar oraz zrzut bajtów w hex i ASCII
- Filtr źródła (Wszystko / Radio / MQTT), wyszukiwarka przeszukująca także treść, kopiowanie pakietu ze wszystkimi odbiorami, eksport do JSON i CSV oraz ikona kosza przy przycisku „Na żywo”, która po potwierdzeniu czyści całą listę. Log trzyma w pamięci do 25 000 wpisów (rozmiar 5 000 / 10 000 / 25 000 wybierasz w panelu; to samo dla logów Debugowania), lista jest wirtualna i szybka także przy pełnym buforze
- **Sniffer:** pakiety czytelnie rozpisane jak w aplikacji (sąsiedzi jako lista z SNR, traceroute jako lista skoków w obu kierunkach, pozycja, NodeInfo, telemetria, routing itd. jako tabele), bufor do 25 000 pakietów (do wyboru 5000 / 10 000 / 25 000) z wirtualną listą, taki sam bufor w logach debugowania

</details>

<a id="pl-ha"></a>

### 🏠 Home Assistant

Czujniki, powiadomienia i automatyzacje dla wybranych węzłów.

Encje i usługi: czujniki telemetrii i statystyk, czujniki binarne (m.in. podpisany XEdDSA, słyszany na bieżącym LoRa), device_tracker, przycisk restartu, encje tekstowe, powiadomienia (notify) dla kanałów i węzłów, wpisy w logbooku, wyzwalacze i akcje urządzeń oraz usługi send_text, send_direct_message, broadcast_channel_message, request_telemetry, request_position, request_traceroute i set_fixed_position. Encja kanału i powiadomienia trzymają się swojego kanału także po zmianie kolejności kanałów na radiu.

<details>
<summary><b>Dodatkowe czujniki i akcje</b></summary>

- Sensor Noise Floor (localStats.noiseFloor)
- Sensory Heap Total / Heap Free (port z upstream dev)
- **state_class:** measurement dla liczników pakietów z localStats
- reply_id w akcjach send_text / send_direct_message / broadcast_channel_message
- **Obsługa Neighbor Info:** lista sąsiadów z SNR w atrybutach i w panelu oraz linie topologii na mapie
- Błędy akcji na węźle (np. „brak odpowiedzi” przy żądaniu pozycji) mają czytelne polskie komunikaty i nie zaśmiecają logu Home Assistanta

</details>

<details>
<summary><b>Urządzenia, obszary i zbieranie danych</b></summary>

- **Ustawienia integracji:** Opcje integracji to menu z osobnymi oknami: „Włączone części” (zbieranie danych, panel, klient webowy, dostęp dla innych programów), urządzenia, obszary, powiadomienia i porty. Każde okno zapisuje od razu.
- **Urządzenia (tylko zbieranie danych):** dodawanie (od razu z obszarem albo bez), usuwanie ze zbierania (znikają też z bazy radia i z panelu), zarządzanie pojedynczym urządzeniem: nazwa, obszar i dane do zbierania.
- **Dane do zbierania:** każdą encję urządzenia zaznaczasz osobno, w grupach (np. bateria, sygnał, pozycja, pogoda). Odznaczone są wyłączane, a po 60 dniach usuwane; zaznaczone ponownie wracają po chwili.
- **Obszary (tylko zbieranie danych):** nowy obszar albo wybrany z listy; dla każdego zaznaczasz, które urządzenia w nim są, zmieniasz nazwę lub usuwasz obszar. Urządzenie może nie mieć obszaru.
- **Scalanie urządzeń po zmianie numeru węzła:** ten sam klucz publiczny PKI (a bez klucza – ta sama nazwa i model) oznacza to samo urządzenie; stare urządzenie jest zastępowane, a encje zachowują historię. Urządzenia można też scalić ręcznie w opcjach integracji → „Scalanie urządzeń”. Zmiana adresu IP radia nie tworzy duplikatu — wykrywanie zeroconf rozpoznaje radio po identyfikatorze i tylko aktualizuje adres
- **Po restarcie:** odczyty węzłów (bateria, napięcie, zajętość kanału i inne) pokazują ostatnią wartość; jeśli przez 3 godziny nie przyjdą nowe, znikają.
- **Zmiana numeru węzła:** jeśli węzeł zmieni tylko numer, a klucz publiczny albo nazwy i model zostaną te same, zbieranie trwa dalej na tym samym urządzeniu, tylko pod nowym numerem. Działa też, gdy stary numer jeszcze siedzi w bazie radia (węzeł bez klucza: dopiero gdy stary numer milczy ponad 30 minut dłużej niż nowy). Scalanie urządzeń w ustawieniach integracji działa teraz także przy wyłączonym panelu, a zapis ustawień nie kasuje już pozostałych opcji (np. sniffera MQTT).
- **Pytanie o scalenie:** gdy zbierany węzeł milknie, a pojawia się węzeł o tej samej nazwie z innym kluczem lub numerem (np. po zmianie klucza albo oprogramowania), w Ustawieniach → Naprawy pojawia się pytanie, czy scalić urządzenia. Po zgodzie zostają encje, historia, nazwa, obszar i ustawienia zbierania. Po odmowie nic się nie zmienia i pytanie o tę parę nie wraca.
- **Scalanie urządzeń (ustawienia integracji):** lista proponowanych par (stary → nowy) z wyborem „scal / nie scalaj” oraz ręczny wybór starego urządzenia i nowego węzła, także gdy nazwy się różnią.
- **Zbieranie danych osobno od panelu:** w Ustawieniach → Funkcje MT_SW → Dane, logi i diagnostyka ustawiasz, ile dni panel trzyma historię węzłów (domyślnie 60, to też najwięcej) (ustawienie panelu). Usunięcie węzła z radia (ręcznie albo czyszczeniem bazy) kończy jego zbieranie bez błędów i usuwa z Home Assistanta jego urządzenie i encje, a integracja pamięta taki węzeł stałe 30 dni (bez ustawiania); jeśli wróci w tym czasie, zbieranie wznawia się samo. Przestanie zbierać węzeł (przycisk „Śledź w Home Assistancie” lub grupa) usuwa go też z urządzenia, więc znika z listy w panelu.
- **Czujnik „Aktywny”:** dla węzłów z MT_SW_FIRMWARE v3 (śledzonych i własnej bramki) pojawia się sam, gdy węzeł przyśle status aktywności; „tak” trzyma się pół godziny od ostatniego znaku życia. Integracja sama węzłów nie odpytuje.

</details>

<a id="pl-extras"></a>

### 🔌 Dodatki

Klient webowy i proxy TCP są domyślnie wyłączone.

<details>
<summary><b>Klient webowy MT_SW i proxy TCP</b></summary>

- Klient webowy MT_SW (domyślnie port 4408) — zbudowany na najnowszej wersji oficjalnego klienta meshtastic/web (wrzesień 2026), w barwach MT_SW (logo, złoto #F5C839 i granat #2C2D3C), z pełnym polskim tłumaczeniem i tłumaczeniami w 22 językach. Nawigacja działa na adresach z `#`, więc odświeżenie strony nie gubi widoku, a bazę węzłów i wiadomości trzyma w przeglądarce. Łączy się z radiem przez integrację, więc nie zrywa połączenia Home Assistanta. Otwiera się z zakładki Radio w panelu; strona z instrukcją połączenia jest po polsku lub angielsku. Uwaga: protokół radia nie ma uwierzytelniania, więc każdy z dostępem do Home Assistanta może wtedy sterować bramką. Opis budowania i wszystkie nasze zmiany względem oryginału są w `meshtastic_web/MTSW_WEB_CLIENT.md` i `meshtastic_web/mtsw-web-client.patch`.
- Lokalne proxy TCP (domyślnie port 4403), które pozwala innym klientom współdzielić jedno połączenie z radiem. Radio zwykle obsługuje jednego klienta naraz, więc inne aplikacje łącz przez to proxy, a nie wprost z adresem radia
- Opcjonalne hasło tego dostępu (8–32 znaki, domyślnie wyłączone): program musi je podać, zanim coś przeczyta lub wyśle (aplikacja na Androida sama o nie zapyta; narzędzia bez takiej funkcji się nie połączą). Połączenie nie jest szyfrowane. Kod hasła i parowania PIN-em: Yevhen Fastiuk, oryginał (MIT).
- **Klient webowy MT_SW:** wbudowany klient webowy przebudowany na najnowszej wersji oryginału (z 19.10.2026) z naszą oprawą (nazwa, logo, kolory, mapa OpenStreetMap) i pełnym polskim tłumaczeniem; nowe teksty (blokada radia, status dostarczenia wiadomości, Mesh Beacon, czujniki, administracja) są przetłumaczone.

</details>

<details>
<summary><b>Funkcje radia z MT_SW_FW (wersja 2 lub nowsza)</b></summary>

- Diagnostyka na żądanie (OnDemand, port 354) w szczegółach węzła: statystyki węzła (bateria, czas pracy, CPU, pamięć, liczniki), ping także z potwierdzeniem, węzły online, błędy routingu, liczniki portów, aktywność eteru, log wymiany pakietów, historia odbioru i wersja MT_SW Firmware. Nazwy portów i błędów są takie same jak w aplikacji na Androida
- **Listy zdalnego węzła** (MT_SW_FIRMWARE v3): w administracji zdalnej odczytasz, kogo węzeł ma w ulubionych i ignorowanych.
- **Statystyki sieci LAN** (MT_SW_FIRMWARE v3): w diagnostyce węzła jego adres w sieci lokalnej, łącze, UDP i MQTT.
- **Statystyki lokalne** (MT_SW_FIRMWARE v3): w Ustawieniach → Telemetria włączasz dodatkową i rozszerzoną telemetrię własnego radia i ustawiasz, co ile ją wysyłać.
- **Status aktywności** (MT_SW_FIRMWARE v3): kropka przy węźle (aktywny / nieaktywny), filtr i sortowanie, pytanie o status w diagnostyce (samoczynne pytanie przy otwarciu węzła tylko po włączeniu), przełącznik w Ustawieniach → Użytkownik. Do własnych powiadomień jest zdarzenie `meshtastic_node_presence`.
- **Sniffer radiowy (Ustawienia → Zaawansowane → Sniffer):** włączanie i wyłączanie przez OnDemand, z ostrzeżeniem przed włączeniem. Stan sniffera jest w pamięci RAM radia, więc po restarcie zawsze jest wyłączony, a włączyć go można tylko na bramce podłączonej do Home Assistanta

</details>

<a id="pl-fixes"></a>

### 🛠️ Poprawki

Stabilniejsze połączenie, porządek w urządzeniach i pewny zapis ustawień.

<details>
<summary><b>Pełna lista</b></summary>

- Deduplikacja encji po unique_id zamiast entity_id (sensor / binary_sensor / device_tracker), także dla notify między config entries
- Stabilny entity_id dzięki suggested_object_id
- model_id przekazywane jako string do rejestru urządzeń
- Usunięte przestarzałe battery_level z device_tracker
- Naprawiony crash przy nienumerycznym state_class na sensorze userString
- Poprawione czyszczenie osieroconych encji/urządzeń — bazuje na skonfigurowanym filtrze węzłów
- Nazwy urządzeń aktualizują się na żywo z NodeInfo
- Naprawiony wolny start HA i zależność pyserial-asyncio-fast
- Wyeliminowany spam duplikatów ID przy race condition async_add_entities
- Przebudowane powiązanie urządzeń dla encji gateway/channel/direct-message (dawniej fix-2.10) — usunięto ustawianie device_info bez config entry (deprecated w HA core, przestałoby działać w HA 2027.8.0); linkowanie odbywa się teraz przez entity_registry.async_update_entity()
- Jednostka µg/m³ korzysta z UnitOfDensity na nowym Home Assistancie i ze starszej stałej CONCENTRATION_MICROGRAMS_PER_CUBIC_METER na starszym (dawniej fix-2.11)
- Encje, urządzenia i filtr węzłów są rozpoznawane po kluczu publicznym PKI, więc przeżywają zmianę numeru węzła (kolizja w sieci, aktualizacja firmware); duplikaty są wykrywane i scalane
- Zmiana filtra węzłów działa od razu, bez przeładowania integracji; usuwanie nieaktualnych węzłów z urządzenia jest ponawiane, a ręczne usuwanie urządzeń jest zawsze dozwolone
- **Stabilniejsze połączenie:** ponowne połączenia pobierają minimalną konfigurację zamiast pełnej synchronizacji, proxy TCP zapamiętuje konfigurację radia, naprawiono ponowne łączenie po USB po zerwaniu oraz podwajanie kanałów po ponownym połączeniu
- **Ponowne łączenie po restarcie radia:** TCP keepalive i strażnik oparty na odpowiedziach radia na heartbeat wykrywają radio, które po restarcie po prostu „znika”, a integracja łączy się ponownie co najwyżej co ~20 s. Gdy radio się zrestartowało, pełna baza węzłów jest pobierana ponownie w tle. Naprawiono też pakiet „rebooted”, który wcześniej zatrzymywał połączenie na stałe
- **Strażnik całej integracji:** jeśli radio nie wraca przez 10 minut mimo ponawiania (restart, zanik prądu, zawieszony stan), integracja przeładowuje się sama i łączy od zera, a gdy radio dalej jest wyłączone, Home Assistant ponawia start, aż wróci. Utrata połączenia, kolejne próby z adresem radia i przywrócenie połączenia są widoczne w zwykłym logu
- Restart radia podłączonego przez USB (port szeregowy zostaje otwarty, a radio po starcie milczy, dopóki klient nie poprosi o konfigurację) jest wykrywany po komunikatach startowych na porcie albo po kilku minutach bez pakietów — integracja sama odnawia wtedy sesję z radiem
- Kanał bez własnej nazwy nazywa się w panelu, ustawieniach i encjach tak jak w firmware i aplikacji — nazwą presetu LoRa (np. „MediumFast”)
- **Start po utracie bazy węzłów w radiu (np. po zaniku zasilania):** kolizje identyfikatorów w rejestrze urządzeń są rozwiązywane automatycznie, każdy węzeł jest budowany osobno, a nieudany start sprząta po sobie (zamyka połączenie, nie zostawia załadowanych platform)
- Zapis ustawień radia z panelu (LoRa, kanały, użytkownik, moduły, bezpieczeństwo) jest niezawodny: integracja nakłada zmiany na bieżącą sekcję zamiast wysyłać same pola z formularza (firmware podmienia całą sekcję, więc wcześniej zerowało się wszystko, czego formularz nie pokazywał — m.in. klucze PKI przy zapisie sekcji Bezpieczeństwo), zapisuje w transakcji edycji (zmiany zapisują się na dysk radia nawet wtedy, gdy inny klient zostawił otwartą transakcję), po zapisie sekcji restartuje radio, żeby zmiana weszła na każdej wersji firmware, obsługuje pola spoza sekcji (stała pozycja, port MQTT, gotowe wiadomości, ekran dotykowy), a panel pokazuje komunikat o udanym albo nieudanym zapisie
- Usuwanie węzła z bazy radia działa — wcześniej integracja czekała bez końca na odpowiedź, której firmware nigdy nie wysyła
- Mapa w panelu nie wysypuje się już błędami Leafleta i rysuje się od nowa tylko wtedy, gdy zmieni się coś, co na niej widać
- **Zapis kanału z panelu nie wyłącza już kanału dodatkowego:** rola była wysyłana w złym miejscu i radio ją pomijało. Zapis zachowuje też pola kanału, których panel nie zna
- Wendorowane protobufy pochodzą wprost z oficjalnego meshtastic/protobufs, bez własnego forka
- Przywrócone nagłówki SPDX/MIT w plikach, które miały je w oryginale; nasze własne pliki źródłowe (bez wygenerowanych i cudzych bibliotek) dostały nagłówek SPDX/MIT „2026 MT_SW”
- Protobufy 2.8.2: wbudowane definicje protokołu odświeżone do najnowszych oryginalnych (meshtastic/protobufs v2.8.2), tej samej wersji co w aplikacji MT_SW_APP; w ustawieniach modułu serial doszły tryby WS85, VE.Direct, MS config, Log, Log text i Modbus, a lista modeli sprzętu zna nowe urządzenia (np. Nodara, Heltec Mesh Pocket V2).

</details>

<a id="pl-install"></a>

## 📦 Instalacja

**Wymagania**

- Home Assistant 2024.11.0 lub nowszy — integracja sama dobiera API rejestru urządzeń i jednostek, więc działa zarówno na starszych wersjach (np. w kontenerze Dockera na OpenMediaVault), jak i na najnowszych
- **Połączenie z radiem:** TCP (WiFi/Ethernet), USB (port szeregowy), Bluetooth albo radio LoRa na USB (MeshStick, MeshToad, MeshTadpole i podobne) przez dodatek [MT_SW_Radio_USB](#pl-radio-usb)
- **Bluetooth z PIN-em:** ustaw w radiu parowanie stałym PIN-em i wpisz go przy dodawaniu lub ponownej konfiguracji. Działa na Bluetooth komputera z Home Assistantem (Linux); przy pośredniku Bluetooth PIN ustawia się w pośredniku.

<a id="pl-radio-usb"></a>

**Radio LoRa na USB (MT_SW_Radio_USB)**

Przy dodawaniu radia wybierz **MT_SW_Radio_USB**. Integracja sama doda repozytorium dodatku, zainstaluje go, uruchomi i połączy się z radiem.

- Działa tylko na Home Assistant OS 64-bit (Raspberry Pi lub komputer x86-64). Na innym systemie zobaczysz krótki komunikat.
- Obsługiwane radia z układem CH341: MeshStick, MeshToad, MeshTadpole, uMesh, Pinedio USB, PiggyStick i zgodne z nimi. Radio rozpoznawane jest samo; gdy się nie uda, wybierz model w konfiguracji dodatku (można też podać własny plik).
- Przy dodawaniu integracja pyta o model radia (domyślnie automatycznie) i wersję oprogramowania: stabilna 2.7.26 (domyślna) lub próbna 2.8.4, która może działać gorzej. Można też wgrać własne oprogramowanie zbudowane na Linuksa (paczka .deb albo program meshtasticd; plik .bin na płytki nie zadziała). W już dodanym radiu wersję zmienisz w opcjach integracji („Radio na USB: oprogramowanie”) albo w panelu w „Aktualizacji oprogramowania”: najnowsze oryginalne (stabilne lub próbne), nasze (gdy będzie na GitHubie), wbudowane 2.7.26 albo własny plik.
- Antenę przykręć przed wpięciem radia. Pierwsza instalacja pobiera obraz dodatku i wymaga internetu.
- Po dodaniu ustaw region radia w panelu (ustawienia LoRa).
- Radio działa na standardowym oprogramowaniu, więc funkcje wymagające MT_SW_FW nie są dostępne.
- Opis i pomoc: [dokumentacja dodatku](mt_sw_radio_usb/DOCS.md).

**Przez wbudowany sklep (Marketplace), krok po kroku** — Home Assistant 2026.11 lub nowszy

1. Wejdź w **Ustawienia → Marketplace** i kliknij **Dodaj z linku** (Add from link).
2. Wklej adres `https://github.com/MT-SW/MT_SW_INTEGRATION` i kliknij **Dodaj**. Przy pierwszym dodaniu sklep poprosi o połączenie z kontem GitHub.
3. Znajdź **MT_SW_INTEGRATION** i kliknij **Zainstaluj**.
4. Uruchom Home Assistanta ponownie.
5. Wejdź w **Ustawienia → Urządzenia i usługi → Dodaj integrację** i wybierz **MT_SW_INTEGRATION**.
6. Połącz się z radiem i wybierz tryb pracy.
7. Gotowe. Panel pojawi się w pasku bocznym (widzą go tylko administratorzy).

**Starszy Home Assistant (przed 2026.11)** nie ma sklepu: dodaj ten sam adres w HACS jako niestandardowe repozytorium typu **Integration**.

**Wersje testowe:** w **Ustawienia → Urządzenia i usługi → Marketplace** otwórz urządzenie MT_SW_INTEGRATION, włącz encję **Pre-release** (domyślnie wyłączona), a potem jej przełącznik.

> **⚠️ Uwaga**
>
> Domena integracji to nadal `meshtastic`, więc **nie instaluj jej razem z integracją meshtastic/home-assistant** (ma tę samą domenę).

**Tryb pracy** (do wyboru przy dodawaniu, można zmienić później)

- Przy dodawaniu integracji, zaraz po połączeniu z radiem, wybierasz tryb pracy. Przy trybie „Tylko panel” kreator pomija wybór węzłów i encji powiadomień

<details>
<summary><b>Jak działają tryby</b></summary>

- Integracja składa się z dwóch części, które działają niezależnie od siebie. Panel MT_SW to aplikacja w pasku bocznym i nie tworzy żadnych encji. Statystyki to urządzenia i encje Home Assistanta dla wybranych węzłów (bateria, sygnał, telemetria, pozycja, powiadomienia), z których korzystają historia, wykresy, karty i automatyzacje
- **Do wyboru są trzy warianty:** „Panel i zbieranie danych” (zalecany), „Tylko panel” i „Tylko zbieranie danych”. Później każdą część włączasz i wyłączasz osobno w Ustawienia → Urządzenia i usługi → MT_SW_INTEGRATION → Konfiguruj → „Włączone części”, bez restartu pozostałych. Klient webowy działa także bez zbierania danych
- **Błąd w jednej części nigdy nie zatrzymuje drugiej:** start odbywa się warstwami (połączenie z radiem → panel → statystyki), a gdy statystyki nie wstaną (np. po utracie bazy węzłów w radiu), panel działa dalej, a statystyki są ponawiane w tle. Panel pokazuje wtedy dyskretny komunikat
- Po wyłączeniu statystyk istniejące encje zostają w Home Assistant jako niedostępne i można je usunąć ręcznie; po wyłączeniu panelu historia wiadomości zostaje zachowana
- **Opcje integracji zawierają tylko ustawienia samej integracji:** włączone części, urządzenia, obszary, powiadomienia i porty. Sniffer i konfigurację radia zmienia się w panelu

</details>

<a id="pl-support"></a>

## ❤️ Wesprzyj projekt

MT_SW jest darmowe i tworzy je społeczność, po godzinach. Jeśli chcesz pomóc, możesz dobrowolnie wesprzeć utrzymanie i rozwój aplikacji, MT_SW_FIRMWARE i tej integracji: https://ko-fi.com/spontanicznemajsterkowanie (nick: spontanicznemajsterkowanie). Wpłaty trafiają na konto dewelopera, który rozdziela je na potrzeby całej ekipy. Integracja zawsze zostaje darmowa. Ten sam link jest w panelu: Ustawienia → Funkcje MT_SW → Pomoc, gdzie możesz też zgłosić błąd lub pomysł.

[![Ko-fi](https://img.shields.io/badge/Ko--fi-spontanicznemajsterkowanie-FF5E5B?logo=ko-fi&logoColor=white)](https://ko-fi.com/spontanicznemajsterkowanie)

<a id="pl-license"></a>

## 📄 Licencja, nazwa i cudze treści

- Nasz kod jest na licencji MIT ([LICENSE](LICENSE)). Dołączone: definicje protokołu (protobufy) i klient webowy na GPL-3.0, obrazki urządzeń na osobnych licencjach ([devices/LICENSE.md](custom_components/meshtastic/ha_frontend/devices/LICENSE.md)) oraz biblioteki MIT, BSD i ISC — pełne noty w [THIRD_PARTY_NOTICES.md](custom_components/meshtastic/THIRD_PARTY_NOTICES.md). Prosimy o dobre praktyki:
  - zmienioną lub cudzą wersję integracji nazwij inaczej i zaznacz, że nie pochodzi od nas;
  - nie przedstawiaj swojego produktu, strony ani grupy jako oficjalnego projektu MT_SW, jeśli nim nie jest;
  - nasze teksty, zrzuty ekranu i dokumentację możesz cytować z podaniem autora i źródła;
  - jeśli chcesz napisać o projekcie lub sieci, odezwij się do nas wcześniej — pomożemy sprawdzić fakty; prosimy nie publikować prywatnych danych osób tworzących projekt
- Nie odpowiadamy za informacje, artykuły, filmy, strony ani wypowiedzi osób i podmiotów trzecich, w tym za błędne, nieaktualne lub niezwiązane z nami fakty. Odcinamy się od stron, struktur, grup i osób, które piszą lub mówią o nas bez kontaktu z nami i bez udziału w naszej społeczności i sieci. Rzetelne informacje o projekcie są w naszych własnych kanałach i repozytoriach (GitHub MT-SW, mt-sw.pl)
- Pytania i zgłaszanie błędów: przez nasze kanały (lokalne grupy, Discord/WhatsApp/Signal, sieć mesh)
- Projekt nie jest afiliowany ani wspierany przez Meshtastic LLC. Meshtastic® jest zarejestrowanym znakiem towarowym Meshtastic LLC. Z integracji korzystasz na własne ryzyko, bez żadnej gwarancji

<a id="pl-credits"></a>

## 🙏 Źródła funkcji

- Integracja zawiera kod z meshtastic/home-assistant (© Pascal Brogle, MIT)
- Parowanie Bluetooth stałym PIN-em i hasło „Dostępu dla innych programów” pochodzą z meshtastic/home-assistant (© 2026 Yevhen Fastiuk, MIT)
- Daring-Designs/meshtastic-ui-ha (MIT) — z tego projektu pochodzi zakładka Ustawienia; pozostałe zakładki panelu są własne
- „Uzupełnij z sieci” czyta (tylko na życzenie) publiczne strony: MeshView, lorastats.pl, MeshMap (meshtastic.liamcottle.net), PotatoMesh. Działa jak w aplikacji MT_SW; kod jest własny.
- Dodatek MT_SW_Radio_USB powstał na podstawie [bruschill/ha-meshtasticd](https://github.com/bruschill/ha-meshtasticd) (MIT); przy instalacji pobiera program `meshtasticd` (GPL-3.0)
- Kody QR tworzy biblioteka [segno](https://github.com/heuer/segno) (BSD-3-Clause), instalowana przez Home Assistanta; działa lokalnie
- Obrazki urządzeń: własne rysunki MT_SW (GPL-3.0-or-later); SenseCAP Indicator na podstawie modelu Seeed Studio (CC BY-SA 4.0), Cardputer na podstawie modelu M5Stack (MIT) — szczegóły w [devices/LICENSE.md](custom_components/meshtastic/ha_frontend/devices/LICENSE.md)

---

<a id="en"></a>

# 🇬🇧 English

**MT_SW_INTEGRATION** connects a LoRa radio to Home Assistant. It is maintained for the Świętokrzyskie mesh network. Besides entities and services it has its own sidebar panel that works like the MT_SW app on your phone, support for MT_SW firmware features and its own MT_SW web client.

> [!IMPORTANT]
> This is an **independent project**. It is not affiliated with or endorsed by Meshtastic LLC. Licences: [License section](#en-license).

**Contents:** [What it does](#en-features) · [Installation](#en-install) · [Support the project](#en-support) · [Licence](#en-license) · [Credits](#en-credits) · [Changelog](CHANGELOG.md)

<a id="en-features"></a>

## ✨ What it does

| | Area | In short |
|---|---|---|
| 📟 | [**Sidebar panel**](#en-panel) | radio, messages, nodes and radio settings |
| 🗺️ | [**Map and terrain**](#en-map) | positions, routes, link planner, panorama, antennas |
| ❤️ | [**Network health**](#en-health) | node ratings, charts, groups, export |
| 🔍 | [**Sniffer**](#en-sniffer) | packet viewer for radio and MQTT |
| 🏠 | [**Home Assistant**](#en-ha) | entities, services, automations, areas |
| 🔌 | [**Extras**](#en-extras) | web client, TCP proxy, MT_SW_FW features |
| 🛠️ | [**Fixes**](#en-fixes) | stability and fixed bugs |

The integration has two independent parts: the **panel** and **data collection** (entities). You can enable both or just one — see [mode](#en-install).

The panel looks like the MT_SW app: the same colours, node cards in node colours and, on a phone, tabs at the bottom. Node list: gateway first, then favourites and most recently heard; on wide screens the selected node's details sit next to the list. Network health and the settings menu follow the app's layout.

<a id="en-panel"></a>

### 📟 Sidebar panel

Works like the phone app, in Polish and English. Visible to administrators only.
- Nodes: node watchdog — when a chosen node stays silent longer than the set time, the panel shows it and fires a `meshtastic_node_silence` event for automations; quiet hours and a test button. Node details show its availability chart for 24 h up to 30 days.

- Weekly network report (Settings → Funkcje MT_SW → Weekly report, off by default): how many nodes were heard in 7 days, how many are active and known — a notification and a `meshtastic_network_report` event.
- Nodes: quick commands `/ping`, `/hello` and `/test` in node details (private, after a key exchange).

- Nodes: a private note about a node (the list search looks through it too) and adding a node to the radio by ID.
- Settings → Security: node color — find a new key with the chosen color and write it to the radio (firmware 2.8+).

- Sharing channels (Settings → Channels) and a contact (node details): a QR code and link in the app's format, made locally.
- Nodes: hop bars, an extra line of readings under the name in the list, and LNA gain correction (your radio in Settings → LoRa, another node's noise floor in its details). Node details also let you invert the current sign and swap the power/battery indication (display only). These switches, filters, sorting, chart choices, map layers, your antennas and similar view settings are stored in Home Assistant, so they are the same on every device.

<details>
<summary><b>Radio and messages</b></summary>

- **Radio:** a card for each gateway — connection, model, role, firmware, uptime, battery, voltage, channel utilization and airtime, noise floor, packet counters, nodes online and total, charts and a channel table. The latest statistics are remembered across restarts until the next packet from the node. The launcher for the embedded web client is here too
- **Messages:** channels and direct messages, sending, history stored in Home Assistant, delivery status with the same texts as the MT_SW app ("Sending...", "Delivered to mesh", "Relayed, not confirmed by recipient", "Delivered to recipient" and full routing-error descriptions); a message without acknowledgement turns into a "Timeout" error after 5 minutes. Long messages (up to 1400 bytes, byte counter) are split into packets in the same format as the app (`[xx i/n] …`, 2.5 s spacing), and received parts are reassembled into one message. The bottom of a bubble looks as in the app: a received message shows SNR and RSSI for a direct link, or the hop count with bars and a relay badge after hops; your own message shows a coloured status icon and text. The message details show the route, the relay it came through, the signal level (SNR and RSSI), the XEdDSA signature and, for sent messages, the relays that heard it. Links in messages are clickable, and links to images can show a preview under the text (as in the app). Images load right away in full resolution, as in the app there is a single mode. Automatic loading is on by default and is switched off in Settings → Funkcje MT_SW → Messages and channels ("Automatically load images from links in chat", a setting shared by all browsers), and then an image loads after you click "Load image". Clicking a thumbnail opens the photo full screen with zoom. The "+" button next to the composer sends a photo: after a confirmation it is uploaded through Home Assistant to the public server catbox.moe (no account or key), and only the link goes into the message, which shows as a preview for the recipient. Messages replayed by a Store & Forward node appear in the conversation marked “replayed” (decoding based on [meshtastic/home-assistant](https://github.com/meshtastic/home-assistant), MIT).
- **Chats like the app:** channel and conversation cards with the last message; on a phone the list first, then the chat with search, mute and menu icons on top.
- **Unread messages:** a count in a circle on each channel, conversation and on the “Messages” tab (muted ones too). A chat opens at the “New messages below” line, and messages become read once you see them. The state is shared by all browsers.
- **Writing and reading:** scroll-to-bottom button, dates in the chat, bold, italic, strikethrough, code and links (bar above the field), “@” node mentions, “Draft” on the list.
- **Gestures and selection:** swipe a bubble to reply, “Select” marks several messages, and new ones wait under the “New below” pill while you read older ones.
- **Reactions:** emoji reactions with a counter are shown under a message; clicking a bubble opens a bar with the menu button, the emoji picker and the recently used ones.
- **Message menu** (three dots on the reaction bar): reply with a quote, copy (also without HTTPS and on iPhone), retry a failed message, forward to another conversation, details, delete.
- **Fill in from the internet** (cloud in a channel): messages from public pages (MeshView, lorastats.pl, MeshMap, PotatoMesh) or from an MQTT buffer, marked "from the internet"; **Check on the internet** shows the gateways that received a message. Add the sources in Settings → Funkcje MT_SW → Messages and channels; nothing is read without a click.
- **Channel note** (panel only) and a **red open lock** when a private message came encrypted with the channel key only.
- **Archive and export** (Settings → Funkcje MT_SW → Data, logs and diagnostics): message files in the `mt_sw_archiwum` folder and download to a file. **Received in 24 h** (history icon above the chat) shows everything that came in lately.
- **Quick replies** (lightning above the chat): a bell and message templates that send instantly or add to the text.
- **Send later** (clock next to "Send"): at a chosen time (up to 7 days ahead) or, in a direct chat, when the person is heard again and present.
- **SOS** (red button in the top bar): hold it and the SOS message goes to the chosen channels and nodes, with the position of the radio connected to HA, repeated if you wish. A received SOS raises an alarm in the open panel (sound after you have touched the page) with the answers "Confirm / I am coming / Calling for help". The `meshtastic_sos` event (`kind`: `sos` or `answer`) lets you send a phone notification when the panel is closed. Works both ways with the MT_SW app. After a HA restart nothing is sent or alarmed again. **It does not replace the emergency number 112.**
  Settings as in the app: a separate text for each channel and node, a notification when someone answers (in the Home Assistant notifications), alarm only after a second SOS, quiet hours with exceptions (by the Home Assistant clock), siren / bell / silent for chosen nodes, automatic removal of history and saving it to a file, hold “Tap” or 1–5 s, and the choice of tabs that show the SOS button.
- **Automatic retry** (circular arrows above the chat): failed messages from the last day go out again, one at a time, once the radio hears a few packets again.
- **Muting:** mute a conversation or a channel from the three-dot menu, or a single device on a channel from its message menu; for 1 hour, 24 hours, 2 days, 1 week, 2 weeks, 1 month or forever. Muted items are marked with an icon. The panel itself sends no notifications, so this is a marker — it changes neither radio settings nor automations.
- **Search in a conversation:** in the three-dot menu; matches are highlighted, Enter and the arrows step from the newest to older ones.

</details>

<details>
<summary><b>Nodes and remote administration</b></summary>

- **Nodes:** a live list, as in the app — changes arrive from the radio connection as they happen, without polling, and adding a favorite, ignoring or removing a node shows immediately on click (if the radio rejects the command, the change is rolled back). Filters: favorites, direct, with position, tracked, hide MQTT, ignored and columns: short name, name, signal, hops, battery, uptime and last heard. Hops are declined in Polish (1 skok, 2 skoki, 5 skoków) and carry a "via (short name)" note with the relay of the latest packet. SNR and RSSI share one column and are shown only for direct links, because with hops they describe the link to the relay, not to the node itself Holding a node card (right click on a computer) opens the menu as in the app: message, favorites, muting notifications in the panel, trace route, activity status, mesh view (terrain panorama from the gateway facing that node, when it has a position), ignore and remove; for your own node, update status.
- **Node details:** data is grouped in categories named as in the Android app — User info, Traceroute (with a chart of the hop count in both directions over time), Neighbor info, Signal quality (a chart of noise floor, RSSI, SNR, Wi‑Fi and Bluetooth and one list: packets heard directly, node statistics as in the app — noise floor, traffic, relayed and canceled, share of received, nodes, uptime, bad — and Wi‑Fi reports, with CSV export), Device, Environment, Air quality and Power metrics, Host metrics (together with resources: CPU, memory, disk, load), PAX and Position. Categories have a "History" button, and those the node can be asked about also have "Request". The history button of a category opens its own screen right away in place of the node details: time range, chart and one scrollable list of entries below (tapping a neighbor or traceroute entry shows its details and a map button). Category charts combine several readings on two axes, and the names under a chart show or hide single lines; environment always has a Weather / Power switch, and power a channel selector with channel names. Charts can be switched to separate ones. History has a selectable range (1 hour, 1 day, 7 days, 14 days, 30 days, all) and is kept for 30 days: data from other nodes is stored as it arrives, our own radio every 15 minutes (adjustable: 1, 5, 15, 30 or 60 minutes; answers to a data request always) (signal quality every 5 minutes per node). The node details show a minimap with the position and the distance from the gateway, and the position history draws the track on a map; clicking a list entry highlights the point on the route. A position entry shows coordinates, altitude and, when the node sends them, satellites, speed and heading. At the top of the details you see the status message the node broadcasts over the mesh (the Status Message module). There are also actions: message, favorite, ignore, remove the node from the radio's database and on-demand diagnostics History entries look like the app's; traceroutes and neighbours show whether they were requested, arrived on their own or got no answer; air quality also shows AQI, VOC and NOx. Info and actions follow the app: a Security row with keys, notification mute, remote session state, metadata refresh and the node's firmware version. The hardware model comes with our drawing of the device (tap to show it full screen, with zoom and drag; where we have pin and part descriptions, a list button shows them, with a note that they are for guidance only) and the node list shows it as a thumbnail; the firmware update screen shows a larger drawing and the device name, also for a manually picked model (the same device list as in the app, offered for our firmware and for another device); the pictures are part of the integration and nothing is fetched from the internet. For RAK4631, Heltec V3, T114 and Wio Tracker L1 you can choose the cased device or the bare board (MT_SW features → Device pictures).
- **Neighbours and routes:** the neighbour count on a node card opens a window with a minimap (only that node and its neighbours, lines in signal colours), the list with SNR and the history of reports; a traced route opens in its own window.
- **Last heard:** the panel remembers the time of every packet heard from a node, including on a non-primary channel (where the radio often does not update its own database), and uses it in the list and in node database cleanup, so nodes active on a secondary channel are no longer mixed up with truly inactive ones
- **Remote administration (in node details, for nodes other than the gateway):** everything goes through the gateway radio to the chosen node, and remote changes require the gateway to hold that node's admin key. The panel sets up and renews the admin session by itself (the key is valid for about 5 minutes). It offers favorites, ignoring and adding a contact to that node's node database, GPIO control (Remote Hardware module: set high/low and read a pin) and the node's full settings in the same window as the gateway settings (LoRa, channels, user, device, modules, actions). Settings are read tab by tab (each only when opened, like in the app), so there is no waiting for everything; reading one tab from a distant node can take several minutes. LoRa and Security changes, shutdown and resets ask for confirmation because they can cut a node off from the mesh for good
- **Quick commands:** in a node's remote administration the /ping, /hello and /test buttons send a plain direct message to that node.
- SNR and RSSI colours as in the app (good – gold, fair – red, weak – purple, none – white; thresholds depend on the modem preset) in the node list, node details, traceroutes, neighbour lists and messages

</details>

<details>
<summary><b>Radio settings</b></summary>

- **Settings:** full configuration of the radio connected to Home Assistant, in groups. Radio config: LoRa (with the full list of presets named as in the app and the "OK to MQTT" and "Ignore MQTT" options), channels (with PSK and location sharing with an adjustable accuracy, also precise), user and status message. Device config: device, position (the fixed position is read from the radio, and when the radio does not report it for the moment — from the last remembered gateway position, as in the app), power, network (WiFi, UDP broadcast, NTP, syslog), display, Bluetooth, security and screen. Module config: MQTT (with map reporting), serial, external notification, Store & Forward, range test, telemetry, canned messages, audio, neighbor info, ambient lighting, detection sensor, Paxcounter, traffic management and Meshbeacon (broadcast and listen, offered region, preset and channel, and broadcast targets). Administration (reboot, shutdown, resets). Under “Funkcje MT_SW”: the Sniffer (radio and MQTT, described below), automatic loading of images from links, and data, logs and diagnostics, i.e. management of the data stored by the panel and cleaning of the radio's node database: by inactivity time and node kind (all, known, unknown), with a preview of what will be removed and an automatic option (every N days it removes nodes inactive for longer than M days). Favorite, ignored and tracked nodes and your own gateway are never removed. Channel keys are given to administrators only by default; a switch under “Funkcje MT_SW” → “Messages and channels” can open them to all users.
- **LoRa settings:** with a preset on there is a "Coding Rate Override" field like in the app — you can raise the coding rate above the preset's own (e.g. 4/5 → 4/8), and "Preset default" stores 0. Firmware applies only a value higher than the preset's (since 2.7.18), so lower ones are not listed (exception: Narrow and Tiny Slow on MT_SW firmware, which can go down to 4/5)
- **Settings:** all time values (position and node info broadcast, telemetry, neighbor info, power, screen, range test, detection sensor, Paxcounter, Meshbeacon, map reporting) are picked from a list ("1 hour", "2 hours"…) with the same values as in the app, for remote nodes too; a value outside the list is shown as "Custom" and left unchanged. The version number (read from manifest.json) is shown at the bottom of the Settings menu. LoRa settings have a "Frequency offset (kHz)" field (−1000…1000) as in the app
- **Node DB cleanup and sending:** a new kind "Only mismatched key" (nodes whose public key changed since first seen), retrying node removal when the radio (e.g. over Bluetooth) briefly refuses the command, a clear message when the radio queue is full while sending, a warning for an acknowledgement with an invalid proof (possibly forged, firmware 2.8+) and a cleanup preview that says how many matching nodes were skipped as protected (favorite, ignored); manual cleanup also removes nodes tracked in Home Assistant and immediately stops tracking them, so their entities disappear without errors

</details>

<details>
<summary><b>Radio updates, disconnecting and logs</b></summary>

- **Firmware (OTA) (Settings → Advanced → Firmware update):** updating the firmware of an ESP32 radio straight from the panel, like in the app. The plain firmware-…-version.bin file (not “factory”, exactly for your board) is uploaded from your computer or fetched from an https URL (e.g. a GitHub release) and stored on the HA server. The update goes over Wi-Fi (the radio must have its Wi-Fi network saved; its address is detected automatically or can be typed in) or over Bluetooth (the radio's BLE address; the HA server needs Bluetooth within range of the radio). The panel asks the radio to restart into OTA mode, sends the file with a SHA-256 checksum, shows progress, disconnects the integration from the radio during the update and reconnects by itself afterwards. nRF52 radios (RAK4631, T-Echo etc.) are updated over Bluetooth (Nordic DFU, Legacy/Adafruit bootloader): choose “nRF52 (DFU)”, upload the DFU package (…-ota.zip) and enter the radio's BLE address. The panel enters DFU mode over Bluetooth like the app, sends the firmware with acknowledgements and retries the session if the link drops. Secure DFU bootloaders are recognised but not supported. New versions (original and MT_SW_FIRMWARE) and new boards from the release files show up by themselves, and the newest is selected by default.
- **Disconnect from the radio (same tab):** buttons for 5, 10, 15 and 30 minutes. For the chosen time the integration closes its connection and does not reopen it, so the radio is free for another app (e.g. an OTA update from your phone). When the time is up the integration reconnects by itself, and “Reconnect now” ends the disconnection early
- **Laid out like the app:** stable and alpha releases or a local file, ours or original; the connected device or another one already waiting in update mode; settings backup on the HA server with restore; erase after update when not connected over the network.
- **Disconnect and OTA:** the timed disconnect also works when a reconnect is in progress (the link is closed instead of being left open) and the integration returns to the radio on its own when the time is up. OTA now ends with a clear error when the radio does not answer instead of hanging, and every stage is written to the log ("OTA: …" entries).
- **Debugging (Settings → Advanced → Debugging):** two separate logs as in the app — "Device" (firmware logs from the radio; over Bluetooth they work with any firmware, over Wi-Fi and USB only with MT_SW firmware, with a switch for the radio's debug logs) and "Integration" (the integration's own logs). Level filter, search, copy and download to a file

</details>

<details>
<summary><b>Other: language, “MT_SW functions”, support</b></summary>

- All texts are in Polish (English as a fallback), and the names in Settings match the MT_SW Android app
- The panel has its own WebSocket backend and persistent history of messages and node data
- **Settings:** laid out like the app — “Configuration” (User, LoRa, Channels, Security, device, modules), “Backup and restore”, “Administration” and “Advanced” (Funkcje MT_SW, firmware update, node database cleanup, debugging, sniffer). On every screen the fields come in the same order as in the app. **Funkcje MT_SW:** Switches (messages and channels, weekly report), Look, data and assistant (data, logs and diagnostics), Network planning, Safety and presence (SOS with its settings right on the page, activity status), Shortcuts and Help.
- **Support and reports:** Settings → Funkcje MT_SW → Help. "Support the project" is a voluntary donation to the developer (nick: spontanicznemajsterkowanie); the integration always stays free. "Report a bug or idea" works like the app: an optional note, an optional package with the integration logs (saved as a file on your computer, you attach it yourself in the group) and a choice of group: Discord, WhatsApp or Signal. It also has a switch for debug log collection (off by default); the full viewer and export are in Settings → Advanced → Debugging.
- **Custom branding:** the MT_SW icon and logo in Home Assistant, in the panel and in the MT_SW web client, together with the brand colours

</details>

<a id="en-map"></a>

### 🗺️ Map and terrain

Nodes on a map and tools for planning links.

<details>
<summary><b>Map and routes</b></summary>

- **Map:** node positions, precision circles, topology lines from NeighborInfo (SNR) and grouping of dense labels, and an "MQTT nodes" filter to hide nodes heard via MQTT. The tile provider is selectable: standard OpenStreetMap (as in the app; darkened in the dark theme), Esri, OpenTopoMap, CARTO, Stadia or a custom URL. Each provider has its own API key, stored in Home Assistant, so it is entered once for every browser and the mobile app. An icon bar sits over the map (filters, map style, layers, planner, panorama, antennas, whole network); "Filter map" offers favourites, last heard time, roles and hiding inactive nodes. The map style list has terrain hillshading (Esri, off by default). In node details you can request air quality, host metrics, PAX and user info, and turn on a node activity notification
- **Hikes and signal survey** (map button, administrators): records the gateway route with GPX export and the signal of heard packets as coloured points. Useful when the gateway moves; nothing is sent.
- **Traceroute on the map:** a traceroute result in the node details has a "Show on map" button (enabled only when every node on the route has a position). The map shows only the nodes of the route; each hop is a thin line with an arrowhead at its end, coloured by signal quality (thresholds depend on the modem preset) with the SNR in dB along the line. Both directions are drawn separately, symmetrically side by side
- **SNR/RSSI colours:** signal quality (SNR colour) is rated against the gateway's modem preset read from its LoRa config, as in the app (before, without a traceroute the LongFast thresholds applied, so e.g. SNR -7 on the Narrow preset showed gold); RSSI joins the rating only together with the noise floor, as in the app
- The position of the gateway itself is resolved from several sources (the radio's node DB, its own position packets, fixed position, the last remembered one, and — when the radio doesn't know its position yet — the Home Assistant home position), and a diagnostic command shows where it came from. A position request for the gateway itself is answered locally, without asking the radio

</details>

<details>
<summary><b>Link planner, terrain panorama, antenna calculator</b></summary>

- **Mesh Link Planer (by MT_SW) in the Map tab:** a link and coverage planner like the one in the MT_SW Android app — points A and B, terrain model and ITM (Longley-Rice) propagation, link budget, terrain profile with the Fresnel zone, coverage as a raster on the map with an opacity slider and a layer list (max 9), optional accurate terrain from OpenStreetMap (data range 5–100 km, 30 km by default; a range above 10 km is downloaded in pieces with a progress bar and can take a few minutes, and when something fails the planner states the reason) and export to CSV, KML, GeoJSON, PNG and PDF
- **Planner:** OpenStreetMap downloads by POST with fallback servers, an automatic retry with a smaller radius and technical details of the error; fallback access through the integration's server
- **Planner:** large terrain data ranges (above 10 km, including 50 and 100 km) are downloaded in pieces, with heavy pieces split, a progress bar and patient waiting for a busy server; the query memory limit on the Overpass server is restored to 256 MiB (a too low one gave false "out of memory"), a separate message when the server refuses, and a longer timeout in the integration's proxy
- **Map filters:** hop count and distance from the gateway.
- **Map points and layers:** waypoints shared over the mesh, KML/KMZ/GeoJSON files (stored in Home Assistant), terrain hillshade (Esri) and NOAA weather radar (USA only).
- **My antennas:** saved calculator settings (stored in Home Assistant).
- **Best place and comparison:** the Planner looks for the spot with the widest reach (terrain only) and keeps link results to compare.
- **Track and range test:** from saved node positions; point colour is signal strength, GPX export.
- **Radio configuration backup:** save to and load from a file (Settings → Backup and restore → Import / Export configuration).
- **Firmware list:** our MT_SW_FIRMWARE and the original one, checksum-verified; settings backup before updating.
- **Terrain panorama:** a window on the Map tab shows the terrain skyline around the gateway (up to 60 km) with nodes placed on it: green ones stand above the ridge in front of them, red ones are hidden by terrain. It uses terrain geometry and Earth curvature (4/3 factor) like the MT_SW_APP app. Options: station position (gateway by default), antenna heights, terrain and node range, favorites only, names, heading and view width; clicking a node in the list turns the view toward it. Drag with the mouse or a finger to turn the view; zoom with the wheel or two fingers. Terrain data: Mapterhorn (same source as the Planner).
- **Antenna calculator:** a window on the Map tab, 13 antenna types (ground plane, dipole, folded, 5/8, J-pole, Slim Jim, collinear, Yagi, Moxon, biquad, helix, patch, coax sections): dimensions, gain, impedance, cable and connector losses, radiated power against band limits. Same maths as the MT_SW_APP app.

</details>

<a id="en-health"></a>

### ❤️ Network health

A quick view of which nodes are doing well and which are not.

<details>
<summary><b>Details</b></summary>

- **Network traffic and devices (as in the app):** the Traffic tab and the Summary show how many packets are heard per minute, hour or day (now, average, last hour, today, 24 hours, chosen period), a rate chart, counters since the device started and tendencies by hour, part of day and weekday. The Summary also has “Devices in the period”: how many are heard, new and gone ones, regulars and brief visitors and when they are around. Separate for each device, the history survives restarts, the numbers are approximate, explained under “i”.
- **Summary and the “i” icon:** the Summary shows the same as in the app (network in numbers, nodes needing attention, power, signal, airtime, traffic, neighbors, messages, rankings), with groups, the table and export below. The “i” icon next to SOS follows the tab: signal, hops and battery in Nodes, conversations and send later in Messages, rating colors in Network health; it is not shown elsewhere. Statistics can be kept up to 60 days. Node detail metrics have an info window with switches, a request for new data, CSV export and a list of readings linked to the chart.
- **Network health:** a new tab rating every node (SNR, battery, activity, channel utilization) with a health ring, tiles, rankings (best and weakest signal, lowest battery, longest uptime, busiest channel, silent the longest), filters, search and export to CSV, Markdown, HTML and text. From this tab you can also switch Home Assistant tracking (entities) on or off for the favorites or the shown nodes in one click, and the node details have a "Track in Home Assistant" button.
- **Network health like the app:** the Network health tab opens straight on seven tabs (Power, Signal, Airtime, Environment, Resources, Traffic, Neighbors), with a node list with rating, small chart and value, search and sorting (by value or last heard). Clicking a node opens large charts with a time range (1 h to all) and min, max and latest values. The earlier summary (ring, rankings, groups, export) is the last tab, "Summary". The lists can be filtered: activity time (1 h to 30 days), favorites (only or without), distance in hops, node group, with position only, hide MQTT and hide ignored; a counter shows how many nodes are left.
- **Node groups and distributions:** in the Network health tab you can create your own node groups (e.g. from the filtered view), add and remove nodes and pick a group as a filter. Groups are stored in Home Assistant and work together with bulk tracking. A PDF export (print dialog) was added.

</details>

<a id="en-sniffer"></a>

### 🔍 Sniffer

Settings → Advanced → Sniffer: what is really on the air.

<details>
<summary><b>Details</b></summary>

- **Two sources:** the radio sniffer (requires MT_SW_FW, see above) and the MQTT sniffer, which subscribes to the same broker as the gateway's MQTT module and therefore also sees traffic from other gateways. The MQTT sniffer runs entirely in Home Assistant, keeps its setting across restarts and is controlled only from the panel
- **The log looks like the Sniffer Log in the app:** packet cards with a coloured stripe by type, sender → recipient with short names, time with milliseconds, newest on top, details on click and a "Live" button (pausing or scrolling down only freezes the view, and the button then shows "N new")
- **Duplicate grouping:** the same packet heard several times — by your own radio, from different MQTT gateways or via different relays — goes into one card marked "Heard N×". Expanding it shows every reception: gateway, delay relative to the first reception, relay matched to known nodes, hop count, SNR and RSSI. Grouping can be turned off
- Decryption the way the firmware does it, by channel hash: with the gateway's channel keys, the public default channels (every modem preset with the default key) and unencrypted channels, including ones whose names the gateway doesn't know. It works the same for the radio and MQTT; packets from gateways that publish to MQTT unencrypted show their full content. The card says which key the packet was read with
- Full packet content, as in the Debug Panel in the app: text, position, NodeInfo, telemetry with values, traceroute with the route both ways and SNR, neighbours, routing, admin, waypoint, OnDemand, map report, Paxcounter, Store & Forward
- When a packet can't be read, you see what it carries: the channel hash with the known channels sharing it (e.g. "LongFast — different key"), a note about private PKI messages (including direct messages to other nodes, which only the recipient can read), the size and a hex and ASCII dump
- Source filter (All / Radio / MQTT), search that also covers the content, copying a packet with all its receptions, export to JSON and CSV, and a trash icon next to the "Live" button that clears the whole list after confirmation. The log keeps up to 25,000 entries in memory (5,000 / 10,000 / 25,000, selectable in the panel; the same for the Debugging logs), and the list is virtualised, so it stays fast with a full buffer
- **Sniffer:** packets laid out readably as in the app (neighbours as a list with SNR, traceroute as a hop list in both directions, position, NodeInfo, telemetry, routing etc. as tables), a buffer of up to 25,000 packets (5000 / 10,000 / 25,000 selectable) with a virtual list, the same buffer size in the debug logs

</details>

<a id="en-ha"></a>

### 🏠 Home Assistant

Sensors, notifications and automations for the selected nodes.

Entities and services: telemetry and statistics sensors, binary sensors (e.g. XEdDSA signed, heard on the current LoRa), device_tracker, a reboot button, text entities, notify entities for channels and nodes, logbook entries, device triggers and actions, and the services send_text, send_direct_message, broadcast_channel_message, request_telemetry, request_position, request_traceroute and set_fixed_position. A channel entity and its notifications stay on their channel even when channels are reordered on the radio.

<details>
<summary><b>Additional sensors and actions</b></summary>

- Noise Floor sensor (localStats.noiseFloor)
- Heap Total / Heap Free sensors (ported from upstream dev)
- **state_class:** measurement for the localStats packet counters
- reply_id support in the send_text / send_direct_message / broadcast_channel_message actions
- **Neighbor Info support:** a neighbor list with SNR in attributes and in the panel, and topology lines on the map
- Node action errors (e.g. "no response" to a position request) have readable Polish messages and no longer clutter the Home Assistant log

</details>

<details>
<summary><b>Devices, areas and data collection</b></summary>

- **Integration settings:** the integration Options are a menu of separate windows: "Enabled parts" (data collection, panel, web client, access for other programs), devices, areas, notifications and ports. Every window saves right away.
- **Devices (data collection only):** adding (with or without an area), removing from collection (also removed from the radio database and the panel), managing a single device: name, area and data to collect.
- **Data to collect:** every entity of a device is ticked on its own, in groups (e.g. battery, signal, position, weather). Unticked ones are disabled and removed after 60 days; ticked again they come back shortly.
- **Areas (data collection only):** a new area or one from the list; for each you tick which devices are in it, rename it or delete it. A device may have no area.
- **Device merging after a node number change:** the same PKI public key (without a key – the same name and model) means the same device; the old device is replaced and its entities keep their history. Devices can also be merged by hand in the integration options → "Merge devices". An IP address change of the radio does not create a duplicate — zeroconf discovery recognises the radio by its identifier and only updates the address
- **After a restart:** node readings (battery, voltage, channel usage and others) show the last value; if nothing new arrives within 3 hours they disappear.
- **Node number change:** if a node changes only its number while its public key (or names and model) stay the same, collection continues on the same device under the new number. This also works while the old number still sits in the radio database (keyless node: only once the old number is silent more than 30 minutes longer than the new one). Merging devices in the integration settings works with the panel turned off too, and saving settings no longer wipes the other options (e.g. the MQTT sniffer).
- **Merge question:** when a collected node goes silent and a node with the same name appears with a different key or number (e.g. after changing the key or the firmware), Settings → Repairs asks whether to merge the devices. If you agree, entities, history, name, area and collection settings are kept. If you refuse, nothing changes and you are not asked about that pair again.
- **Merge devices (integration settings):** a list of suggested pairs (old → new) with "merge / do not merge", and choosing the old device and the new node by hand, also when the names differ.
- **Data collection separate from the panel:** in Settings → Funkcje MT_SW → Data, logs and diagnostics you set how many days the panel keeps node history (60 by default, which is also the most) (a panel setting). Removing a node from the radio (by hand or by cleaning the database) ends its collection without errors and removes its device and entities from Home Assistant, and the integration remembers such a node for a fixed 30 days (not configurable); if it comes back in that time, collection resumes by itself. Stopping collection for a node (the "Track in Home Assistant" button or a group) also removes it from the device, so it disappears from the panel list.
- **“Active” sensor:** for MT_SW_FIRMWARE v3 nodes (tracked ones and your gateway) it appears by itself once a node sends its activity status; “on” lasts half an hour from the last sign of life. The integration never asks nodes itself.

</details>

<a id="en-extras"></a>

### 🔌 Extras

The web client and the TCP proxy are disabled by default.

<details>
<summary><b>MT_SW web client and TCP proxy</b></summary>

- MT_SW web client (port 4408 by default) — built on the latest official meshtastic/web client (September 2026), in MT_SW colours (logo, gold #F5C839 and navy #2C2D3C), with a full Polish translation and translations in 22 languages. Navigation uses `#` addresses, so reloading the page keeps the view, and the node and message database is kept in the browser. It talks to the radio through the integration, so Home Assistant's own connection is not dropped. It opens from the Radio tab of the panel; the connection instructions page is in Polish or English. Note: the radio protocol has no authentication, so anyone with access to Home Assistant can then control the gateway. How it is built and all our changes relative to the original are in `meshtastic_web/MTSW_WEB_CLIENT.md` and `meshtastic_web/mtsw-web-client.patch`.
- Local TCP proxy (port 4403 by default) that lets other clients share the single connection to the radio. The radio usually serves one client at a time, so connect other apps through this proxy rather than straight to the radio's address
- An optional password for this access (8–32 characters, off by default): a program must send it before it can read or send anything (the Android app asks for it by itself; tools without that cannot connect). The connection is not encrypted. Password and PIN pairing code: Yevhen Fastiuk, original project (MIT).
- **MT_SW web client:** the built-in web client was rebuilt on the latest upstream version (from 2026-10-19) with our branding (name, logo, colours, OpenStreetMap map) and a full Polish translation; the new texts (radio lockdown, message delivery status, Mesh Beacon, sensors, administration) are translated.

</details>

<details>
<summary><b>Features for radios with MT_SW_FW (version 2 or newer)</b></summary>

- On-demand diagnostics (OnDemand, port 354) in the node details: node stats (battery, uptime, CPU, memory, counters), ping including the acknowledged variant, nodes online, routing errors, port counters, air activity, packet exchange log, RX history and MT_SW Firmware version. Port and error names are the same as in the Android app
- **Remote node lists** (MT_SW_FIRMWARE v3): in remote administration you can read which nodes it has as favorites and ignored.
- **LAN statistics** (MT_SW_FIRMWARE v3): in node diagnostics, its local network address, link, UDP and MQTT.
- **Local statistics** (MT_SW_FIRMWARE v3): in Settings → Telemetry you switch on your radio's extra and extended telemetry and set how often it is sent.
- **Activity status** (MT_SW_FIRMWARE v3): a dot next to the node (active / inactive), filter and sorting, asking for the status in diagnostics (asking automatically when a node is opened only if you switch it on), a switch in Settings → User. The `meshtastic_node_presence` event is there for your own notifications.
- **Radio sniffer (Settings → Advanced → Sniffer):** enabled and disabled through OnDemand, with a warning before enabling. The sniffer state lives in the radio's RAM, so it is always off after a reboot, and it can only be enabled on the gateway connected to Home Assistant

</details>

<a id="en-fixes"></a>

### 🛠️ Fixes

A steadier connection, tidy devices and reliable settings saving.

<details>
<summary><b>Full list</b></summary>

- Deduplicates entities by unique_id instead of entity_id (sensor / binary_sensor / device_tracker), including notify entities across config entries
- Stable entity_id via suggested_object_id
- model_id passed as a string to the device registry
- Removed deprecated battery_level from device_tracker
- Fixed a crash from non-numeric state_class on the userString host sensor
- Fixed cleanup of orphaned entities/devices — now based on the configured node filter rather than live coordinator presence
- Device names now sync live from NodeInfo updates
- Fixed slow Home Assistant startup and the pyserial-asyncio-fast dependency
- Eliminated duplicate-entity-ID spam caused by a race in async_add_entities
- Reworked device linkage for gateway/channel/direct-message entities (formerly fix-2.10) — stopped setting device_info at construction (deprecated in HA core, would break in HA 2027.8.0); linkage now goes through entity_registry.async_update_entity() instead
- The µg/m³ unit uses UnitOfDensity on newer Home Assistant and the older CONCENTRATION_MICROGRAMS_PER_CUBIC_METER constant on older ones (formerly fix-2.11)
- Entities, devices and the node filter are recognized by the PKI public key, so they survive a node number change (mesh collision, firmware update); duplicates are detected and merged
- A node filter change applies immediately without reloading the integration; removal of stale nodes from the device is retried, and manual device removal is always allowed
- **A steadier connection:** reconnects fetch a minimal config instead of a full sync, the TCP proxy caches the radio configuration, and USB reconnecting after a drop and channel doubling after a reconnect are fixed
- **Reconnecting after a radio restart:** TCP keepalive and a watchdog based on the radio's heartbeat replies detect a radio that simply "vanishes" on restart, and the integration reconnects at most every ~20 s. When the radio has restarted, the full node database is re-fetched in the background. The "rebooted" packet, which used to stop the connection for good, is fixed too
- **An integration-level supervisor:** if the radio doesn't come back for 10 minutes despite retrying (restart, power loss, a stalled state), the integration reloads itself and connects from scratch, and if the radio is still off, Home Assistant keeps retrying the startup until it returns. Connection loss, retry attempts with the radio's address and the restored connection are visible in the regular log
- A restart of a radio connected over USB (the serial port stays open and the radio stays silent after boot until the client asks for its configuration) is detected from the boot messages on the port or after a few minutes without packets — the integration then renews the session with the radio by itself
- A channel without its own name is named in the panel, settings and entities the same way as in the firmware and the app — after the LoRa preset (e.g. "MediumFast")
- **Startup after the radio loses its node database (e.g. after a power cut):** identifier collisions in the device registry are resolved automatically, every node is built on its own, and a failed startup cleans up after itself (closes the connection, leaves no platforms loaded)
- Saving radio settings from the panel (LoRa, channels, user, modules, security) is reliable: the integration applies changes on top of the current section instead of sending only the form's fields (the firmware replaces the whole section, so everything the form didn't show used to be wiped — including the PKI keys when saving the Security section), writes inside an edit transaction (changes reach the radio's storage even if another client left a transaction open), reboots the radio after saving a section so the change applies on every firmware version, handles fields outside the section (fixed position, MQTT port, canned messages, touchscreen), and the panel shows a message on success or failure
- Removing a node from the radio's database works — previously the integration waited forever for a reply the firmware never sends
- The panel map no longer floods the log with Leaflet errors and is only redrawn when something visible on it changes
- Saving a channel from the panel no longer disables a secondary channel: the role was sent in the wrong place and the radio ignored it. Saving also keeps the channel fields the panel does not know
- Vendored protobufs come straight from the official meshtastic/protobufs, without a custom fork
- SPDX/MIT license headers restored in the files that had them in the original; our own source files (excluding generated and third-party bundles) now carry an SPDX/MIT "2026 MT_SW" header
- Protobufs 2.8.2: the built-in protocol definitions were refreshed to the latest original ones (meshtastic/protobufs v2.8.2), the same version as in the MT_SW_APP app; the serial module settings gained the WS85, VE.Direct, MS config, Log, Log text and Modbus modes, and the hardware model list knows the new devices (e.g. Nodara, Heltec Mesh Pocket V2).

</details>

<a id="en-install"></a>

## 📦 Installation

**Requirements**

- Home Assistant 2024.11.0 or newer — the integration picks the right device-registry and unit APIs by itself, so it runs on older versions (e.g. in a Docker container on OpenMediaVault) as well as on the newest ones
- **Connection to the radio:** TCP (WiFi/Ethernet), USB (serial port), Bluetooth, or a LoRa USB radio (MeshStick, MeshToad, MeshTadpole and alike) through the [MT_SW_Radio_USB](#en-radio-usb) app
- **Bluetooth with a PIN:** set the radio to fixed-PIN pairing and enter the PIN when adding or reconfiguring it. Works with the Bluetooth of the Home Assistant computer (Linux); with a Bluetooth proxy the PIN is set in the proxy.

<a id="en-radio-usb"></a>

**LoRa USB radio (MT_SW_Radio_USB)**

When adding a radio, choose **MT_SW_Radio_USB**. The integration adds the app repository, installs and starts the app and connects to the radio.

- Works only on 64-bit Home Assistant OS (Raspberry Pi or x86-64). On other systems you get a short message.
- Supported CH341 radios: MeshStick, MeshToad, MeshTadpole, uMesh, Pinedio USB, PiggyStick and compatible ones. The radio is detected automatically; if that fails, choose the model in the app configuration (your own file is also possible).
- When adding, the integration asks for the radio model (automatic by default) and the firmware version: stable 2.7.26 (default) or trial 2.8.4, which may work worse. You can also upload your own firmware built for Linux (a .deb package or the meshtasticd program; a .bin file for boards will not work). For a radio that is already added, change the version in the integration options (“USB radio: firmware”) or in the panel under “Firmware update”: the newest original (stable or trial), ours (when it is on GitHub), the built-in 2.7.26 or your own file.
- Attach the antenna before plugging the radio in. The first install downloads the app image and needs internet access.
- Then set the radio region in the panel (LoRa settings).
- The radio runs standard firmware, so features that need MT_SW_FW are not available.
- Details and help: [app documentation](mt_sw_radio_usb/DOCS.md).

**Through the built-in Marketplace, step by step** — Home Assistant 2026.11 or newer

1. Go to **Settings → Marketplace** and select **Add from link**.
2. Paste `https://github.com/MT-SW/MT_SW_INTEGRATION` and select **Add**. The first time, the Marketplace asks you to connect a GitHub account.
3. Find **MT_SW_INTEGRATION** and select **Install**.
4. Restart Home Assistant.
5. Go to **Settings → Devices & services → Add integration** and pick **MT_SW_INTEGRATION**.
6. Connect to the radio and choose the mode.
7. Done. The panel appears in the sidebar (administrators only).

**Older Home Assistant (before 2026.11)** has no Marketplace: add the same address in HACS as a custom repository of type **Integration**.

**Test releases:** under **Settings → Devices & services → Marketplace** open the MT_SW_INTEGRATION device, enable the **Pre-release** entity (disabled by default), then turn its switch on.

> [!WARNING]
> The integration domain is still `meshtastic`, so **do not install it next to the meshtastic/home-assistant integration** (same domain).

**Mode** (chosen when adding, can be changed later)

- When adding the integration, right after connecting to the radio, you choose the mode. With "Panel only" the wizard skips choosing nodes and notify entities

<details>
<summary><b>How the modes work</b></summary>

- The integration consists of two parts that work independently. The MT_SW panel is the sidebar app and creates no entities. Statistics are Home Assistant devices and entities for the selected nodes (battery, signal, telemetry, position, notifications), which history, graphs, cards and automations are built on
- **There are three options:** "Panel and data collection" (recommended), "Panel only" and "Data collection only". Later each part is turned on and off on its own under Settings → Devices & services → MT_SW_INTEGRATION → Configure → "Enabled parts", without restarting the others. The web client also works without data collection
- **A failure in one part never stops the other:** startup runs in layers (radio connection → panel → statistics), and if statistics fail to start (e.g. after the radio lost its node database), the panel keeps working and statistics are retried in the background. The panel then shows an unobtrusive notice
- After disabling statistics, existing entities stay in Home Assistant as unavailable and can be removed manually; after disabling the panel, the message history is kept
- The integration options hold only settings of the integration itself: enabled parts, devices, areas, notifications and ports. The sniffer and the radio configuration are changed in the panel

</details>

<a id="en-support"></a>

## ❤️ Support the project

MT_SW is free and built by the community in their spare time. If you want to help, you can voluntarily support the upkeep and development of the app, MT_SW_FIRMWARE and this integration: https://ko-fi.com/spontanicznemajsterkowanie (nick: spontanicznemajsterkowanie). Donations go to the developer's account, who shares them among the whole team. The integration always stays free. The same link is in the panel: Settings → Funkcje MT_SW → Help, where you can also report a bug or an idea.

[![Ko-fi](https://img.shields.io/badge/Ko--fi-spontanicznemajsterkowanie-FF5E5B?logo=ko-fi&logoColor=white)](https://ko-fi.com/spontanicznemajsterkowanie)

<a id="en-license"></a>

## 📄 Licence, name and third-party content

- Our code is MIT licensed ([LICENSE](LICENSE)). Bundled: protocol definitions (protobufs) and the web client under GPL-3.0, the device pictures under their own licences ([devices/LICENSE.md](custom_components/meshtastic/ha_frontend/devices/LICENSE.md)), plus MIT, BSD and ISC libraries — full notices in [THIRD_PARTY_NOTICES.md](custom_components/meshtastic/THIRD_PARTY_NOTICES.md). Please follow good practice:
  - please give a modified or third-party version of the integration a different name and state that it does not come from us;
  - please do not present your product, website or group as an official MT_SW project if it is not;
  - you may quote our texts, screenshots and documentation, naming the author and source;
  - if you want to write about the project or the network, please contact us beforehand — we will help check the facts; please do not publish private data of the people behind the project
- We are not responsible for information, articles, videos, websites or statements made by third parties, including incorrect, outdated or unrelated facts about us. We distance ourselves from websites, structures, groups and persons who write or speak about us without any contact with us and without taking part in our community and network. Reliable information about the project is in our own channels and repositories (GitHub MT-SW, mt-sw.pl)
- Questions and bug reports: through our channels (local groups, Discord/WhatsApp/Signal, the mesh network)
- This project is not affiliated with or endorsed by Meshtastic LLC. Meshtastic® is a registered trademark of Meshtastic LLC. You use the integration at your own risk, with no warranty

<a id="en-credits"></a>

## 🙏 Sources

- The integration contains code from meshtastic/home-assistant (© Pascal Brogle, MIT)
- Bluetooth pairing with a fixed PIN and the password of “Access for other programs” come from meshtastic/home-assistant (© 2026 Yevhen Fastiuk, MIT)
- Daring-Designs/meshtastic-ui-ha (MIT) — the Settings tab comes from that project; the other panel tabs are our own
- "Fill in from the internet" reads public pages (only on request): MeshView, lorastats.pl, MeshMap (meshtastic.liamcottle.net), PotatoMesh. It works like in the MT_SW app; the code is our own.
- The MT_SW_Radio_USB app is based on [bruschill/ha-meshtasticd](https://github.com/bruschill/ha-meshtasticd) (MIT); during installation it downloads `meshtasticd` (GPL-3.0)
- QR codes are made by the [segno](https://github.com/heuer/segno) library (BSD-3-Clause), installed by Home Assistant; it works locally
- Device pictures: our own MT_SW drawings (GPL-3.0-or-later); SenseCAP Indicator based on the Seeed Studio model (CC BY-SA 4.0), Cardputer based on the M5Stack model (MIT) — details in [devices/LICENSE.md](custom_components/meshtastic/ha_frontend/devices/LICENSE.md)
