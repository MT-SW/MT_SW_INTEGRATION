# Changelog / Lista zmian

Najpierw część polska, niżej angielska. The Polish part comes first, the English one below.

Zmiany w MT_SW_INTEGRATION. Opis funkcji: [README.md](README.md).

---

# Polski

## 2.9.0

- **Nowe wersje i płytki same:** aktualizator pokazuje nowe wydania i nowe płytki z plików MT_SW_FIRMWARE bez aktualizacji integracji; nasze wydania nazywają się np. „MT_SW_FIRMWARE V2 (2.8.2)”.
- **Odwrócony znak prądu i zamiana zasilanie/bateria:** zmiana działa od razu w szczegółach węzła i w Zdrowiu sieci, także na małych wykresach.
- **Korekta wzmocnienia (LNA):** działa także na liście węzłów i w RSSI w historii sygnału, przyjmuje wartości od -30 do 60 dB; zamiana zasilanie/bateria działa też na karcie Radio.
- **Ustawienia wspólne dla wszystkich urządzeń:** znak prądu, zasilanie/bateria, nazwy kanałów zasilania, filtry i sortowanie, wykresy, warstwy mapy, moje anteny i podobne wybory zapisują się w Home Assistancie.
- **Przekaźnik („przez”):** zamiast numeru typu 0x03 nic się nie pokazuje, gdy węzła nie znamy; gdy pasuje kilka węzłów, po kliknięciu wybierasz, który otworzyć.
- **Pisanie wiadomości:** po wysłaniu Enterem lub przyciskiem kursor zostaje w polu i można pisać dalej (wcześniej uciekał i otwierał się asystent).
- **Alpha w aktualizatorze:** pokazuje swoją najnowszą wersję, także starszą niż stabilna; wycofane wydanie nie zostaje wybrane.
- **Kanały:** przełącznik „Wzmocnione szyfrowanie” (od firmware 2.8.1), z ostrzeżeniem przed włączeniem.
- **Radio na USB:** w już dodanym radiu można zmienić oprogramowanie (najnowsze oryginalne, nasze — gdy będzie na GitHubie, wbudowane albo własny plik), w opcjach integracji albo w panelu (Aktualizacja oprogramowania); dodatek 1.0.9.
- **Inne urządzenie pod tym samym numerem:** gdy pod numerem węzła pojawi się inny klucz, odczyty poprzedniego urządzenia są czyszczone, także te pamiętane po restarcie.
- **Sąsiedzi:** liczba sąsiadów zostaje po restarcie; encja jest niedostępna dopiero po ok. 8 godzinach bez nowej listy.
- **Zbieranie danych:** usunięty przycisk „Pobierz sąsiadów” (o sąsiadów pytasz w panelu).
- **Zbieranie danych:** usunięta encja „Wyciszony”.
- **Obrazki urządzeń:** wybór „same płytki” jest zapisany w Home Assistancie i nie wraca do domyślnego po restarcie.
- **Zdrowie sieci, Podsumowanie:** wybrany okres nie pokazuje więcej godzin, dni ani pakietów, niż obejmuje.
- **Ruch w sieci i urządzenia:** tempo pakietów (na minutę, godzinę, dobę), wykres, tendencje i „Urządzenia w okresie” — jak w aplikacji, w zakładce Ruch i w Podsumowaniu; osobno dla każdego urządzenia, liczby przybliżone.
- **Radio na USB:** przy dodawaniu można wgrać własne oprogramowanie (program na Linuksa); dodatek 1.0.8.
- **Logi debugowania:** przełącznik w panelu zostaje włączony po restarcie, więc log obejmuje także start integracji.
- **Po restarcie:** bateria, napięcie, zajętość kanału i inne odczyty pokazują ostatnią wartość; jeśli przez 3 godziny nie przyjdą nowe, znikają.
- **Przełączanie urządzenia:** zakładka wczytuje się od nowa; wcześniej np. Ustawienia mogły pokazywać poprzednie urządzenie, a zapisać w nowym.
- **Kilka urządzeń:** wykresy na karcie Radio pokazują dane właściwego urządzenia i wypełniają się także, gdy nie zbierasz dla niego żadnych węzłów.
- **Plakietki węzłów klikalne:** nadawcy wiadomości, przekaźniki („przez”) i węzły, które odebrały wiadomość, otwierają szczegóły węzła; w wiadomościach „przez” zamiast „via”.
- **Telefon:** po powrocie do panelu na iPhonie powiększony ekran sam wraca do normalnego; zawieszone odświeżanie po powrocie z tła samo rusza od nowa.
- **Plakietki i skoki:** węższe plakietki węzłów, a przy skokach w wiadomościach króliczek, ten sam co na liście węzłów.
- **Dół dymków w wiadomościach:** jak w aplikacji — SNR i RSSI albo liczba skoków z kreskami i plakietką przekaźnika, a pod własnymi ikona i stan w kolorze.
- **„Przez co doleciało”:** węzeł dobierany jak w aplikacji (najbliższy i ostatnio słyszany), więc zamiast numeru typu 0x3f widać nazwę.
- **Plakietki z krótkimi nazwami węzłów:** wszędzie mają stałą szerokość.
- **Opisy pinów i części:** w pełnym widoku obrazka urządzenia przycisk z listą pokazuje opisy (tam, gdzie je mamy), z uwagą, że są poglądowe. Nowe rysunki z aplikacji.
- **Obrazek urządzenia na pełnym ekranie:** powiększanie przyciskami, dwoma palcami i kółkiem myszy oraz przesuwanie, jak w aplikacji.
- **Czas aktywności na liście węzłów:** szary dla węzłów niesłyszanych od 2 godzin lub dłużej.
- **Obrazki urządzeń:** przełącznik w Funkcjach MT_SW (jak w aplikacji) — urządzenie w obudowie albo sama płytka (RAK4631, Heltec V3, T114).
- **Panel po powrocie z tła:** dane pobierają się od nowa po powrocie do aplikacji lub przeglądarki, a gdy Home Assistant zostawi pusty ekran, strona odświeża się sama.
- **Poprawione błędy w logu:** węzeł widziany pod starym i nowym numerem nie tworzy zdublowanych encji; przeładowanie integracji i aktualizacja panelu przy otwartej stronie nie zgłaszają już błędów.
- **Usunięte pozorne ustawienia:** pola, których radio z MT_SW_FIRMWARE nie używa (wyjście JSON w MQTT, „Zawsze wskazuj północ”, potrójne kliknięcie, włącznik GPS zastąpiony trybem GPS, włącznik i źródło wejściowe wiadomości predefiniowanych). Strona „Ekran” widoczna tylko dla radia z ekranem dotykowym.
- **Jeszcze bliżej aplikacji:** w Snifferze jeden wybór (wyłączony / radio / MQTT) z ostrzeżeniem; w czyszczeniu bazy kolejka jako plakietki; w Meshbeacon starsza wiadomość tekstowa; w konfiguracji urządzenia spis plików z pamięci radia; zakładki logów jak w aplikacji.
- **Ustawienia jak w aplikacji:** Import i Eksport konfiguracji wprost na liście ustawień; Sniffer z ikonami zapisu, ustawień i kosza u góry; czyszczenie bazy węzłów z przełącznikami i suwakami; zakładki w Debugowaniu; w „Użytkowniku” ID węzła, model sprzętu i wiadomość statusu; w wiadomościach predefiniowanych brakujące zdarzenia enkodera i poprawione pola.
### Ulepszenia
- Nasze obrazki urządzeń w panelu: miniatura na liście węzłów i rysunek w szczegółach węzła z powiększeniem jak w aplikacji, a na ekranie aktualizacji radia sam większy rysunek, który razem z nazwą zmienia się po ręcznym wyborze modelu; lista urządzeń jak w aplikacji (przy oryginalnym oprogramowaniu tylko wybór wersji), wersje stabilne i alfa jak w aplikacji; numer wersji na urządzeniu i wersje oryginalne jako same trzy liczby (np. 2.8.2), nasze wydania pełną nazwą; obrazki są w integracji, nic nie jest pobierane z internetu. Nowe i poprawione rysunki z aplikacji (m.in. płytki w obudowach, Raspberry Pi, kolejne urządzenia do ręcznego wyboru przy aktualizacji); płytki o wspólnym modelu rozpoznawane po nazwie oprogramowania. Klient web pokazuje te same obrazki.
- Panel pamięta wybrane radio, gdy podłączonych jest kilka.
- Bluetooth z PIN-em: przy dodawaniu i ponownej konfiguracji radia można wpisać jego stały PIN (Bluetooth komputera z Home Assistantem, nie przez pośrednika).
- „Dostęp dla innych programów”: można ustawić hasło (8–32 znaki), bez którego program nie skorzysta z radia. Domyślnie wyłączone.
- Przytrzymanie węzła na liście (prawy przycisk myszy na komputerze) otwiera menu węzła jak w aplikacji; „Otwórz widok sieci” pokazuje panoramę terenu w stronę węzła.
- Ustawienia ułożone jak w aplikacji: działy „Konfiguracja”, „Kopia zapasowa i przywracanie”, „Zarządzanie” i „Zaawansowane”; na każdym ekranie radia i modułów karty i pola w kolejności z aplikacji; „Funkcje MT_SW” podzielone na te same działy. SOS w Funkcjach MT_SW otwiera od razu ustawienia (kanały, węzły, wiadomość, powtarzanie, odbiór, historia, przytrzymanie). Wyszukiwarka ustawień znajduje nasze funkcje; „Mesh Link Planer” otwiera od razu planer; usunięte martwe skróty i przycisk zgłoszeń przez GitHub.
- SOS: brakujące opcje z aplikacji — osobne treści dla adresatów, powiadomienie o odpowiedzi, alarm po drugim SOS, ciche godziny, syrena / dzwonek / cichy, usuwanie i zapis historii, „Dotyk” i 1 s, wybór kart z przyciskiem SOS. W ustawieniach duży przycisk SOS jak w aplikacji, a węzły przy wyborze mają plakietki.
- Ustawienia MT_SW_FIRMWARE (statystyki lokalne w Telemetrii, status aktywności w Użytkowniku) są widoczne zawsze; bez v3 są wyszarzone, z wyjaśnieniem jak w aplikacji.
- Wiadomości jak w aplikacji: liczba nieprzeczytanych przy każdym kanale i rozmowie oraz na zakładce „Wiadomości”, linia „Nowe wiadomości poniżej” z otwarciem rozmowy w tym miejscu, nowe pole pisania (rośnie do trzech linii, licznik pod koniec miejsca, przycisk „Zaplanuj” nad polem). Na telefonie Enter z klawiatury robi nową linię, wysyła przycisk.
- Czat jak w aplikacji: okrągły przycisk „na dół” (od 10 nowych z nazwą i liczbą), daty „Dziś” i „Wczoraj”, jeden nagłówek dla kolejnych wiadomości tej samej osoby, pasek pogrubienia, kursywy, przekreślenia, kodu i linku, oznaczanie przez „@”, na liście kolory kanałów i węzłów oraz „Szkic”.
- Czat: przesunięcie dymka palcem w prawo to odpowiedź, zaznaczanie wielu wiadomości (kopiowanie i usuwanie), pigułka „Nowe poniżej” przy czytaniu starszych i nazwy po „@” już w polu pisania.
- Usunięte wiadomości i rozmowy znikają z otwartego panelu od razu, bez odświeżania.
- Jeden wygląd ustawień: działy w kartach, takie same listy wyboru, pola i przyciski na telefonie i komputerze; kopia konfiguracji jako dwa wiersze; czyszczenie bazy węzłów na własnej stronie.
- Panel trzyma historię domyślnie 60 dni (było 30). Zapisane dotąd 30 dni zmienia się raz na 60; inne wartości i późniejszy wybór 30 zostają.
- Szczegóły węzła: „Jakość sygnału” jak w aplikacji — wykres i jedna lista z pakietami, statystykami węzła (w miejsce dawnej kategorii „Pakiety”) i raportami Wi‑Fi; można poprosić węzeł o statystyki i zapisać je do pliku.
- Historia pozycji jako karty jak w aplikacji, z satelitami, prędkością i kierunkiem.
- Przyciski przybliżania małej mapy jak w aplikacji.
- Wykresy w szczegółach węzła do wyboru: połączone albo pojedyncze, jak dotąd.
- Nowe ustawienie „Zapis danych naszego radia” (co 1, 5, 15, 30 lub 60 minut; domyślnie 15, wcześniej stale 30) — dla zapisu i wykresów. Przerzedzane jest tylko to, co radio wysyła samo (osobno każdy rodzaj danych); odpowiedzi na „Żądaj danych” zapisują się zawsze.
- Wykresy w szczegółach węzła jak w aplikacji: kilka odczytów na jednym wykresie z dwiema osiami; dotknięcie nazwy pod wykresem włącza lub chowa odczyt, a wybór jest pamiętany.
- Metryki środowiskowe z przełącznikiem Pogoda / Zasilanie; zasilanie z wyborem kanału i własnymi nazwami kanałów (w tej przeglądarce).
- Jakość powietrza: AQI wyliczane z PM2.5 oraz indeksy VOC i NOx; PAX z linią „razem”.
- Zakresy czasu w szczegółach węzła jak w aplikacji: domyślnie 24 h i tylko te, do których sięgają dane.
- Sąsiedzi węzła jak w aplikacji: wykres liczby sąsiadów i średniego SNR, pod nim lista zgłoszeń; dotknięcie otwiera listę z SNR i przycisk „Pokaż na mapie” z minimapą (zamiast widoku na dużej mapie). Ikonka sąsiadów na liście węzłów otwiera od razu okno z ostatnim pakietem.
- Szczegóły węzła: Śledzenie trasy na górze jak w aplikacji; historia każdej kategorii otwiera się na osobnym ekranie: wykres u góry, a pod nim jedna przewijana lista wpisów (także dla tras i pozycji).
- Wykresy dla wszystkich pozostałych odczytów: wiatr, deszcz, światło, UV, promieniowanie, odległość, waga, gleba, IAQ, opór gazu, czujniki 1-Wire, kanały zasilania 4–8.
- Panel zapisuje teraz historię list sąsiadów (kto i z jakim SNR), jakości powietrza, metryk hosta i licznika PAX.
- Radia LoRa na USB (MeshStick, MeshToad, MeshTadpole, uMesh, Pinedio, PiggyStick lub własny plik; dodatek restartuje zawieszone radio, pilnuje, czy to to samo radio, i przywraca uszkodzone ustawienia; przy dodawaniu pytanie o model i oprogramowanie 2.7.26 lub próbne 2.8.4, a dla własnego pliku przykład, jak ma wyglądać; log dodatku pokazuje, co dzieje się ze sprzętem; szukanie radia można przerwać, a po 5 nieudanych próbach samo się kończy): przy dodawaniu radia nowy wybór MT_SW_Radio_USB, który sam instaluje, uruchamia i łączy dodatek (tylko Home Assistant OS 64-bit).
- Nowy wygląd w stylu aplikacji: barwy, karty węzłów w kolorach węzłów z większą liczbą danych, okrągłe wskaźniki radia.
- Karty węzłów jak w aplikacji: zasilanie, pakiety i zasoby; jeden pasek wyszukiwania z filtrami pod ikoną.
- Dymki w kolorach węzłów; ustawienia na telefonie jako lista z powrotem; kanały i klient web jako kafle; wypełnione wykresy.
- Szczegóły węzła i diagnostyka na żądanie w kartach jak w aplikacji; poprawione menu filtrów.
- Lista węzłów: bramka pierwsza, potem ulubione i ostatnio słyszane; na szerokim ekranie lista i szczegóły obok siebie.
- Zdrowie sieci jak w aplikacji; ustawienia, zdalne kontakty, GPIO i paski mapy w nowym układzie; ocena sygnału, klucz publiczny i wersja oprogramowania w węzłach.
- Na komputerze menu z boku; nowa karta radia ze wskaźnikami i słupkami; menu ustawień z ikonami; kolorowe plakietki w wiadomościach.
- Szczegóły węzła w kolejności z aplikacji, z listami odczytów pod wykresami; Funkcje MT_SW jako menu w grupach; mapa z paskiem ikon, oknem „Filtruj mapę” i listą stylów.
- Szczegóły węzła: prośby o jakość powietrza, statystyki hosta, PAX i informacje o użytkowniku; powiadomienie o aktywności węzła; ostatnia wydana wersja oprogramowania przy bramce.
- Mapa: cieniowanie rzeźby terenu (domyślnie wyłączone).
- Wiadomości i okno doręczenia wyglądem jak w aplikacji; menu ustawień w kartach z opisami, na komputerze dwie listy obok siebie.
- Czaty jak w aplikacji: karty kanałów i rozmów, na telefonie najpierw lista, potem rozmowa z ikonami u góry.
- Liczba sąsiadów na karcie węzła, okno z sąsiadami i widok na mapie; wyznaczona trasa w osobnym oknie.
- Ustawienia: pola i przełączniki jedno pod drugim, w stylu aplikacji (podpis na ramce pola, włączony przełącznik podświetlony), wyszukiwarka w menu, kanały jako karty z kłódką i ikonami.
- Szczegóły węzła na telefonie mieszczą się na ekranie i dają się zamknąć.
- Karty węzłów pokazują wszystkie czujniki jak aplikacja: wiatr, deszcz, światło, UV, promieniowanie, odległość, wagę, glebę, IAQ, PAX, kanały zasilania, sygnał Wi-Fi i Bluetooth.
- Mapa: Wędrówki i badanie sygnału z pozycji bramki, z zapisem trasy do GPX.
- Aktualizacja radia jak w aplikacji: stabilna, alpha lub plik lokalny, podłączone lub inne urządzenie, model i wersja, opis wydania, kopia ustawień na serwerze z przywracaniem, kasowanie po aktualizacji (nie przez sieć).
- Kopia i przywracanie kluczy, nowy klucz, klucze administratora, strefa czasowa z Home Assistanta.
- Kanały: edycja w oknie, „Dodaj kanał”, przeciąganie kolejności, usuwanie.
- Ustawienia sniffera w osobnym oknie, czas trasy, planowanie sieci w skrótach.
- Ustawienia modułów jak w aplikacji: brakujące pola (m.in. włącznik telemetrii, sąsiedzi przez LoRa, dzwonek, flagi położenia), moduł TAK; bez skrótów 5/10/30 minut; widoczne ramki przełączników.
- W szczegółach węzła: odwrócenie znaku prądu i wskazania zasilanie/bateria.
- Ocena sygnału ze znaczkiem i kolorem; liczniki online, aktywne, wyświetlone i łącznie nad listą węzłów.
- Ponowne kliknięcie otwartej zakładki przywraca widok od początku.
- Poprawione przełączanie zakładek w Zdrowiu sieci; w Radiu zniknął napis „Połączona”.
- Poprawki z oryginału: wiadomości po ponownym połączeniu, wiadomość prywatna do radia drugiej bramki, adresat w zdarzeniu wysłanej wiadomości, Bluetooth, dodawanie znanej bramki, wspólne powiadomienia dwóch bramek, formularz portu.
- Dodawanie węzła po ID w okienku; krzyżyk czyszczący wyszukiwanie węzłów.
- Węzły pokazują wszystkie czujniki (odczyty z osobnych pakietów są łączone); na komputerze lista i szczegóły przewijają się osobno.
- Poprawka pustej małej mapy w szczegółach węzła na telefonie.
- Kliknięcie w liczbę aktywnych węzłów na karcie pokazuje jej opis.
- Nazwy i opisy pól w ustawieniach takie jak w aplikacji; poprawiona ostatnia wydana wersja oprogramowania w szczegółach węzła.
- Ikonka „i” obok SOS z objaśnieniem sygnału, skoków i baterii.
- Zdrowie sieci: nowe Podsumowanie jak w aplikacji; w szczegółach węzła dłuższa, przewijana lista odczytów i wybór czasu trzymania statystyk (do 60 dni, dla administratora).
- Metryki w szczegółach węzła jak w aplikacji: wykres z legendą, przewijana lista odczytów, okno „Informacja” z przełącznikami, prośba o nowe dane, zapis CSV i zaznaczanie odczytu na wykresie.
- Ocena sygnału i kolory ocen w Zdrowiu sieci jak w aplikacji; przyciski przybliżania mapy w stylu aplikacji.

### Poprawione błędy
- MT_SW_Radio_USB 1.0.7: dodatek nie zostaje już na zawsze w stanie „uruchamia się”.
- Po wysłaniu wiadomości tekst nie zostaje już w polu pisania.
- Dymek własnej wiadomości ma wszystkie rogi zaokrąglone jednakowo.
- Ikonka „i” na górnym pasku pokazuje pomoc do otwartej zakładki, a gdzie pomocy nie ma, nie wyświetla się.
- Przyciski przybliżania na mapie wyglądają tak samo jak na małej mapie w szczegółach węzła.
- Dla własnego radia zniknęły informacje o użytkowniku i śledzenie trasy (nie działały); pytanie o status aktywności w menu węzła tylko przy MT_SW_FIRMWARE.
- Szczegóły węzła: kolejność i nazwy jak w aplikacji, wiersz „Bezpieczeństwo”, oba klucze przy niezgodności, wyciszanie powiadomień, odświeżanie metadanych i wersja oprogramowania zdalnego węzła.
- Historia węzła pokazuje wpisy jak w aplikacji (urządzenie, środowisko, zasilanie, jakość powietrza z AQI, VOC i NOx, PAX, trasy, sąsiedzi); trasy i prośby o sąsiadów mają oznaczone ręczne, automatyczne i bez odpowiedzi.
- Szczegóły węzła i historia jak w aplikacji: kafle mają tylko środowisko, zasilanie i jakość powietrza; historia hosta pokazuje wpisy z czasem pracy, procesorem, pamięcią, dyskami, obciążeniem i ciągiem użytkownika.
- Przełącznik „Pogoda / Zasilanie” w metrykach środowiskowych jest zawsze widoczny.
- „Jakość sygnału” i ikony w rogu karty węzła są teraz takie jak w aplikacji.
- Mała mapa w szczegółach węzła nie zostaje już na wierzchu otwartych ekranów i okien.
- Siła sygnału Wi‑Fi i Bluetooth węzłów z naszym firmware jest teraz odczytywana (wcześniej zawsze pusta).
- Napięcie i prąd w metrykach środowiskowych nazywają się jak w aplikacji.
- Widok sąsiadów nie kadrował mapy i pokazywał całą sieć zamiast samych sąsiadów.
- Nieudane wczytanie mapy nie zawiesza już przeglądarki (panel próbował w kółko bez przerwy).
- Zdrowie sieci (także Podsumowanie) i linie sąsiadów na mapie oceniają sygnał tymi samymi progami co reszta panelu, zależnie od presetu radia.
- Zdrowie sieci: Środowisko i Ruch nie pokazują już „brak danych”, gdy dane są; drugie kliknięcie zakładki wraca do listy.
- Lista węzłów: równy układ SNR, RSSI i oceny; ocena nie jest zaniżana przez szum innego węzła. Na telefonie ponowne kliknięcie zakładki przewija do góry.
- Encje kanałów i powiadomienia trzymają się swojego kanału po zmianie kolejności kanałów na radiu.
- Seria wiadomości z automatyzacji nie ginie: teksty idą do radia w odstępie 2,5 sekundy.
- Liczba przeskoków, sygnał i znacznik MQTT odświeżają się z odbieranych pakietów; zdjęty w radiu znacznik „ulubiony” lub „ignorowany” znika też w Home Assistancie.
- Prośba o dane lub pozycja bez ustalenia nie kasuje znanych odczytów; rola Client, liczniki równe zero i zasilanie bez odczytu baterii pokazują się poprawnie.
- Przy kilku bramkach akcje wybierają właściwą po encji kanału lub urządzeniu.
- Wiadomości: niewysłany tekst zostaje przy swojej rozmowie, a nowe wiadomości nie zrzucają widoku na dół przy czytaniu starszych.
- Radio USB bez nazwy producenta, koniec dodawania węzłów, powód odmowy zapisu, klient web na porcie pośrednim i Bluetooth: poprawki z oryginału.

## 2.8.22

Pełne wydanie: wszystkie zmiany z wydań testowych 2.8.22.test.1–8 (niżej).

## 2.8.22.test.8

### Poprawione błędy
- Diagnostyka na żądanie otwiera się zaraz pod swoim przyciskiem.
- Diagnostyka na żądanie: status aktywności i statystyki sieci LAN mają nazwy i opisy.

## 2.8.22.test.7

### Ulepszenia
- Kanały w kolejności z radia, z numerami.
- Notatka kanału nie nazywa się już „Notatka o węźle”.
- Wiadomości: pasek ikon nad rozmową zastąpiony menu pod trzema kropkami przy kanale, z opisami; w tym menu jest też „Wyczyść wiadomości”.

### Poprawione błędy
- Po zapisie ustawień znów widać „Zapisano na radiu”.
- Szybkie odpowiedzi (błyskawica) wczytują się także zaraz po otwarciu panelu.

## 2.8.22.test.6

### Poprawione błędy
- Panel nie zgłasza błędu po aktualizacji, gdy strona nie była przeładowana.
- Czujnik kierunku wiatru nie jest już oznaczany jako prędkość wiatru.

## 2.8.22.test.5

### Ulepszenia
- Lista węzłów: nazwa stoi tuż obok skrótu.

### Poprawione błędy
- Zapamiętane bramki widać w szczegółach wiadomości od razu po otwarciu.

## 2.8.22.test.4

### Ulepszenia
- Lista węzłów: numer ID w jednej linijce z nazwą.
- Sprawdzanie bramek: chmurka obok X w oknie szczegółów wiadomości.
- Pod wiadomością ikona z liczbą węzłów, przez które została przekazana.

## 2.8.22.test.3

### Poprawione błędy
- Ekran aktualizacji radia (OTA) nie kończy się już błędem przy otwieraniu.

### Ulepszenia
- „Funkcje MT_SW”: Sniffer, Firmware, Pamięć, Czat i Debugowanie rozwijają się na miejscu; z pozostałych stron wraca się jednym przyciskiem w to samo miejsce.
- Sprawdzanie bramek: chmurka w linijce pod wiadomością zamiast pozycji w menu, bramki pokazane krótkimi nazwami; każde sprawdzenie jest zapamiętane.
- Ustawienia: korekta wzmocnienia i kod QR kanałów są wewnątrz swoich paneli; status aktywności i statystyki lokalne widać także bez firmware v3 (zablokowane).
- Lista węzłów: odczyty w jednej linijce z ikonami (także czas pracy), status aktywności jako ludzik obok tarczy i globusa; kolumny „Bateria” i „Czas pracy” usunięte.
- Wiadomości: dotknięcie linijki pod tekstem od razu otwiera szczegóły; ikona kosza z dymka usunięta (usuwanie jest w menu wiadomości).

## 2.8.22.test.2

### Nowe funkcje
- **SOS w panelu** (czerwony przycisk na górnym pasku): wysyłanie po przytrzymaniu, powtarzanie z przerwaniem, lista odpowiedzi, alarm z dźwiękiem po odebraniu SOS i zdarzenie `meshtastic_sos` do automatyzacji. Działa w obie strony z aplikacją MT_SW. Nie zastępuje numeru 112.

### Ulepszenia
- Zbieranie danych: encja „Aktywny” dla węzłów z MT_SW_FIRMWARE v3 — pojawia się sama, gdy węzeł przyśle status aktywności. „Tak” trzyma się pół godziny od ostatniego znaku życia.
- Aktualizacja radia: wybór „Nasze MT_SW / Oryginalne” z listą wersji i modeli, pobieranie z kontrolą sumy; przed aktualizacją zapisuje się kopia ustawień.
- Okno „Nowości” po aktualizacji.
- Akcje urządzenia: zapis konfiguracji radia do pliku i wczytanie z pliku (bez kluczy bezpieczeństwa).
- Sniffer: „Wczytaj zapis” — przeglądanie wcześniej wyeksportowanego pliku JSON.
- Panorama terenu: opcja „Budynki i lasy” (dane OpenStreetMap, do 3 km).
- Mapa: trasa wybranego węzła z pomiarem zasięgu (kolor = siła sygnału) i zapis do pliku GPX.
- Planer: najlepsze miejsce na węzeł (do 10 km wokół punktu) oraz zapis i porównanie wyników łącza.
- Kalkulator anten: „Moje anteny” — zapis i szybkie przywracanie ustawień anteny.
- Mapa: punkty (waypointy) — odbieranie, dodawanie, edycja i usuwanie; przycisk „Warstwy”: własne pliki KML, KMZ i GeoJSON, cieniowanie rzeźby terenu i radar pogodowy (tylko USA, jak w aplikacji).
- Mapa: filtry liczby skoków i odległości od bramki.
- Panorama terenu: obracanie i przybliżanie myszką (kółko) i palcami.
- Home Assistant nie czeka już przy starcie na całą listę węzłów z radia: panel rusza od razu, a lista i urządzenia węzłów dochodzą w tle.
- Wiadomości: reakcje emoji — widać je pod wiadomością, a kliknięcie dymka otwiera pasek, z którego dodasz własną.
- Wiadomości: menu wiadomości — odpowiedź z cytatem, kopiowanie (także bez HTTPS i na iPhonie), ponowne wysłanie, przekazanie dalej, szczegóły i usuwanie.
- Wiadomości: wyciszanie rozmowy, kanału i urządzenia na kanale (na czas albo na zawsze).
- Wiadomości: wyszukiwanie w rozmowie z zaznaczaniem trafień i strzałkami.
- Węzły: status aktywności (czy ktoś jest przy węźle) — ikona na liście i w szczegółach, filtr „Tylko aktywne”, sortowanie wg aktywności, pytanie o status i przełącznik w ustawieniach własnego radia (MT_SW_FIRMWARE v3). Zmiana statusu wysyła zdarzenie `meshtastic_node_presence` do automatyzacji.
- Ustawienia → Telemetria: statystyki lokalne własnego radia (dodatkowa i rozszerzona telemetria oraz co ile je wysyłać; MT_SW_FIRMWARE v3).
- Diagnostyka węzła: statystyki sieci LAN (adres w sieci lokalnej, Wi-Fi lub Ethernet, UDP i MQTT; MT_SW_FIRMWARE v3).
- Administracja zdalna: odczyt list ulubionych i ignorowanych zdalnego węzła (MT_SW_FIRMWARE v3).
- Wiadomości: „Uzupełnij z sieci” — kanał można uzupełnić o wiadomości z publicznych stron (MeshView, lorastats.pl, MeshMap, PotatoMesh) i z bufora MQTT, z oznaczeniem „z internetu”; „Sprawdź w sieci” pokazuje, które bramki odebrały wiadomość. Źródła dodajesz w Ustawienia → Funkcje MT_SW.
- Wiadomości: „Wyślij później” — o wybranej godzinie albo w rozmowie prywatnej, gdy osoba będzie dostępna.
- Wiadomości: automatyczne ponawianie nieudanych wiadomości (przycisk nad rozmową), gdy sieć znów będzie słychać.
- Wiadomości: szybkie odpowiedzi (szablony) nad polem pisania, z dzwonkiem; można je zmieniać.
- Wiadomości: archiwum w folderze Home Assistanta i pobieranie do pliku (tekst, tabela, Markdown; Ustawienia → Funkcje MT_SW) oraz lista odebranych z ostatnich 24 godzin.
- Wiadomości: własna notatka o kanale; czerwona otwarta kłódka, gdy prywatna odpowiedź przyszła tylko z kluczem kanału.
- Węzły: strażnik węzła — gdy wybrany węzeł milczy dłużej niż ustawiony czas, panel to pokazuje i wysyła zdarzenie `meshtastic_node_silence` do automatyzacji; godziny ciszy i przycisk testowy. W szczegółach węzła wykres jego dostępności z 24 godz. do 30 dni.
- Raport tygodniowy sieci (Ustawienia → Funkcje MT_SW, domyślnie wyłączony): ile węzłów było słychać w 7 dni, ile jest aktywnych i ile znanych — powiadomienie i zdarzenie `meshtastic_network_report`.
- Węzły: szybkie komendy `/ping`, `/hello` i `/test` w szczegółach węzła (prywatnie, po wymianie kluczy).
- Węzły: prywatna notatka o węźle (wyszukiwarka listy też ją przeszukuje) i ręczne dodanie węzła do radia po ID.
- Ustawienia → Bezpieczeństwo: kolor węzła — szukanie nowego klucza w wybranym kolorze i zapis do radia (firmware 2.8+).
- Udostępnianie kanałów (Ustawienia → Kanały) i kontaktu (szczegóły węzła): kod QR i link w formacie aplikacji, tworzone lokalnie.
- Węzły: kreski skoków, dodatkowa linia z odczytami pod nazwą na liście oraz korekta wzmocnienia LNA (własnego radia w Ustawienia → LoRa, szumu innego węzła w jego szczegółach).

## 2.8.22.test.1

### Ulepszenia
- Log pokazuje, który krok startu trwa za długo (pomoc przy problemie z uruchomieniem po restarcie).

## 2.8.21

### Ulepszenia
- W ustawieniach integracji jest nowa pozycja „Scalanie urządzeń”: proponowane pary z wyborem „scal / nie scalaj” i ręczny wybór urządzeń. Zastępuje „Scal duplikaty”.
- Ikona integracji i klienta web jest taka jak w aplikacji: zaokrąglona, z gradientem.
- Historia panelu jest zapisywana na dysk najwyżej raz na minutę (mniejsze zużycie karty pamięci).
- Mapa w ciemnym motywie: standardowa OpenStreetMap jest przyciemniona.
- Komunikaty o błędach w panelu są krótkie, a szczegóły techniczne trafiają do logu.
- Dopracowane okna zarządzania urządzeniami i obszarami w opcjach integracji (listy i przyciski).

### Poprawione błędy
- Na telefonie mapa otwiera się tak, żeby było widać całą naszą sieć (daleki węzeł oddala mapę tylko, gdy rysuje się do niego linia połączenia).
- Po wyjściu z zakładki Firmware (OTA) panel przestaje w tle odpytywać integrację.
- Czyszczenie bazy węzłów: zamiast „brak połączenia z radiem” widać, że czyszczenie już trwa albo że nie wybrano kryteriów.
- Sniffer: eksport do CSV i JSON działa (wcześniej integracja odrzucała zapytanie).
- Kalkulator anten i panorama terenu nie chowają się już pod otwartym planerem.
- Telefon: ID węzła w tabeli węzłów nie łamie się już na dwie linie.
- Węzeł, który zmienił numer, jest odnajdywany od razu, a nie dopiero przy godzinnym odświeżeniu.
- Po przeładowaniu integracji nie zostają w tle stare nasłuchy encji powiadomień.
- Usługi i powiadomienia wysyłające wiadomość zgłaszają błąd, gdy się nie wyśle, a długi tekst dzielą na części tak jak panel.
- Akcje na węzłach (wiadomość, pozycja, telemetria, trasa) nie kończą się już losowo błędem przy wyborze urządzenia.
- Przy starcie Home Assistant nie ostrzega już o przestarzałym UNDEFINED.
- Encja „Status połączenia” pokazuje „Disconnected”, gdy łącze z radiem jest zerwane (wcześniej zawsze „Connected”).
- Gdy radio nie wraca przez 10 minut, integracja naprawdę przeładowuje się i łączy od nowa (wcześniej kończyło się to błędem).
- Numer kanału spoza listy daje czytelny błąd zamiast awarii.
- Dwie bramki uruchamiane jednocześnie nie powodują błędu przy dodawaniu panelu.
- Przerwane zapytanie do radia nie zostawia zadań działających w tle.
- Uporządkowana lista rozpoznawanych urządzeń USB (bez powtórzeń).
- Formularz dodawania radia pamięta wpisany adres po błędzie i pokazuje błąd także dla radia wykrytego automatycznie.
- Pozycja węzła jest widoczna od razu po dodaniu.
- Niepełne dane węzła (brak nazwy lub identyfikatora) nie przerywają działania.
- Stare odczyty środowiskowe znikają, gdy węzeł przestaje je podawać.
- Odświeżanie i opcje nie wiszą bez końca, gdy radio nie odpowiada.
- Przerywanie zadań (np. po przekroczeniu czasu) działa poprawnie i nie zostawia wiszących operacji.
- Serwer TCP: program, który nie nadąża odbierać, jest rozłączany i nie wstrzymuje pozostałych.
- Przerwane pobieranie ustawień przy starcie nie jest uznawane za udane.
- Żadne pytanie o dane radia nie czeka bez końca, gdy radio nie odpowiada.
- Zbieranie danych działa na starszym Home Assistancie (przypisywanie urządzeń do bramki).
- Klient web: nazwa MT_SW we wszystkich tekstach, złote przyciski w jasnym motywie, poprawiony nagłówek na telefonie, zgłoszenia błędów trafiają do repozytorium integracji.
- Po instalacji nowej wersji (także testowej o tym samym numerze) telefon i przeglądarka od razu pobierają nowy panel.
- Telefon: numer wersji w Ustawieniach panelu nie rozpycha już paska podzakładek.
- iPhone: zniknął pusty pas nad nagłówkiem panelu, a pole wiadomości i „Wyślij” nie są już ucięte u dołu.
- Automatyczne czyszczenie nie usuwa węzłów tylko dlatego, że radio nie zapisało im czasu, i nie pokazuje „ostatniego sprawdzenia”, którego nie było.
- Węzeł usunięty w panelu (albo czyszczeniem bazy) znika razem z urządzeniem i encjami w Home Assistancie, także przy kilku usunięciach pod rząd.
- Węzeł nie jest już pokazywany jako słyszany „bardzo dawno”, gdy radio nie zna godziny.
- Węzeł, który jeszcze się nie przedstawił (np. słyszany tylko na innym kanale niż główny), pojawia się od razu, a nie dopiero po ponownym połączeniu.
- Zmiana nazwy węzła jest widoczna od razu.
- Potwierdzenia wiadomości w panelu nie giną i pojawiają się od razu; pole wiadomości nie czeka już na odpowiedź adresata, a wiadomość wysłana bez prośby o potwierdzenie nie pokazuje fałszywego błędu.
- Wiadomości wysłane bez prośby o potwierdzenie (np. z automatyzacji) docierają dalej niż do najbliższych sąsiadów.
- Bluetooth: radio bez PIN-u łączy się bez wymuszonego parowania; parowanie następuje dopiero, gdy radio tego wymaga.
- Uszkodzony pakiet nie zatrzymuje odbioru, a po zerwaniu łącza wysyłanie nie zawiesza się na „pełnej kolejce”.
- Program podłączony do serwera TCP nie może rozłączyć Home Assistanta od radia.
- Czujniki jakości powietrza odświeżają się na bieżąco i mają poprawne rodzaje (PM1.0, PM10) oraz jednostkę liczby cząstek.
- Węzeł, który nie podaje modelu urządzenia, nie przerywa już zbierania danych.
- iPhone: panel mieści się na ekranie, a pole wiadomości jest widoczne bez przewijania.

### Licencje
- Dopisana nota o prawach MT_SW i pełne noty licencji dołączonego kodu (plik THIRD_PARTY_NOTICES.md).

### Nazwy
- Formularze zgłoszeń i pomysłów na GitHubie są po polsku i angielsku i prowadzą do naszego repozytorium; plik ZIP w wydaniu nazywa się `MT_SW_INTEGRATION.zip`.
- W ustawieniach integracji, opisach akcji, panelu i komunikatach aktualizacji radia zamiast „Meshtastic” jest teraz MT_SW, LoRa lub mesh.

### Bezpieczeństwo
- Klucze kanałów dostaje domyślnie tylko administrator; w panelu można to zmienić na „wszyscy użytkownicy”.
- Hasła i klucze radia nie trafiają już do logów, zdarzeń Home Assistanta ani dziennika snifera.
- W eksporcie CSV (zdrowie sieci, sniffer, planer) nazwy i wiadomości z radia nie są już traktowane przez arkusz jak formuły.
- Nazwy węzłów odebrane z radia są na mapie pokazywane jako zwykły tekst i nie mogą już uruchomić kodu w panelu.
- Hasło Wi-Fi, klucz prywatny, hasło MQTT, PIN Bluetooth i klucze kanałów nie są już zapisywane w atrybutach encji ani w pliku diagnostyki.

### Nowe funkcje
- Zaktualizowane definicje protokołu (protobufy 2.8.4 oraz nowe pola statystyk na żądanie, jak w aplikacji) — przygotowanie pod przyszłe funkcje.
- Nowa wersja klienta web (nowy układ ekranów i konfiguracja radia krok po kroku) z naszymi kolorami i polskim tłumaczeniem.
- Nowe ustawienia integracji: osobne okna „Włączone części”, urządzeń i obszarów; urządzeniu można zmienić nazwę i obszar.
- Wybór zbieranych encji dla każdego urządzenia; odznaczone są usuwane po 60 dniach.
- Włączanie i wyłączanie części nie restartuje pozostałych, a klient webowy działa także bez zbierania danych.
- Panel pokazuje wiadomości zaległe odesłane przez węzeł Store & Forward (oznaczone „zaległa”); automatyzacje na nie nie reagują.

## 2.8.20

### Nowe funkcje
- Zakładka „Zdrowie sieci” z zakładkami wskaźników, rankingami, grupami węzłów i rozkładami.
- Panorama terenu i kalkulator anten w zakładce Mapa.
- „Funkcje MT_SW” w Ustawieniach, „Wesprzyj projekt”, zbieranie logów i zgłaszanie błędów.
- Okna „Zarządzanie urządzeniami” i „Zarządzanie obszarami” w opcjach integracji.
- Szybkie komendy /ping, /hello i /test w administracji zdalnej.

### Ulepszenia
- Zbieranie danych działa osobno od panelu; liczbę dni historii ustawiasz w panelu (do 60).
- Węzeł po zmianie numeru zbiera dalej na tym samym urządzeniu.
- Klient webowy MT_SW na nowszej wersji oryginału, z pełnym polskim tłumaczeniem.
- Protobufy 2.8.2.

### Poprawione błędy
- Odłączenie od radia na czas i aktualizacja przez sieć (OTA).

## Wcześniejsze wersje

### Nowe funkcje
- Własny panel w pasku bocznym: radio, wiadomości, węzły, mapa, sąsiedzi, sniffer i ustawienia radia.
- Mesh Link Planer w zakładce Mapa.
- Sniffer z odszyfrowywaniem i pełnym dekodowaniem pakietów.
- Czujniki szumu tła i pamięci urządzenia, obsługa informacji o sąsiadach.
- Czyszczenie bazy węzłów radia i scalanie urządzeń po zmianie numeru.
- Własna ikona, logo i kolory MT_SW.

### Ulepszenia
- Węzły i encje rozpoznawane po kluczu publicznym.
- Zmiana filtra węzłów działa bez przeładowania integracji.
- Planer pobiera duże obszary kawałkami.

### Poprawione błędy
- Ponowne łączenie po restarcie radia i po zerwaniu USB.
- Zapis ustawień radia i kanałów nie zeruje już pozostałych pól.
- Usuwanie węzła z bazy radia.
- Zdublowane encje, osierocone urządzenia i wolny start Home Assistanta.

---

# English

## 2.9.0

- **Inverted current sign and power/battery swap:** a change applies at once in node details and in Network health, including the small charts.
- **LNA gain correction:** also applies to the node list and to RSSI in signal history, accepts -30 to 60 dB; the power/battery swap also applies on the Radio tab.
- **Settings shared by all devices:** current sign, power/battery swap, power channel names, filters and sorting, charts, map layers, your antennas and similar choices are stored in Home Assistant.
- **Relay (“via”):** no more numbers like 0x03 when the node is unknown; when several nodes match, clicking lets you choose which one to open.
- **Writing messages:** after sending with Enter or the button the cursor stays in the field, so you can keep typing (before, it was lost and the assistant opened).
- **Alpha in the updater:** shows its own newest version, even if older than stable; a withdrawn release does not stay selected.
- **New versions and boards by themselves:** the updater shows new releases and new boards from the MT_SW_FIRMWARE files without an integration update; our releases are named e.g. “MT_SW_FIRMWARE V2 (2.8.2)”.
- **Channels:** an “Enhanced encryption” switch (firmware 2.8.1 and newer), with a warning before turning it on.
- **USB radio:** the firmware of a radio that is already added can be changed (newest original, ours when it is on GitHub, built-in or own file), in the integration options or in the panel (Firmware update); app 1.0.9.
- **Another device under the same number:** when a different key appears under a node number, the previous device's readings are cleared, including those kept across restarts.
- **Neighbors:** the neighbor count survives a restart; the entity becomes unavailable only after about 8 hours without a new list.
- **Data collection:** the “Request neighbors” button is gone (ask for neighbors in the panel).
- **Data collection:** the “Muted” entity is gone.
- **Device pictures:** the “bare boards” choice is saved in Home Assistant and no longer resets after a restart.
- **Network health, Summary:** a chosen period no longer shows more hours, days or packets than it covers.
- **Network traffic and devices:** packet rate (per minute, hour, day), chart, tendencies and “Devices in the period” — as in the app, in the Traffic tab and the Summary; separate for each device, approximate numbers.
- **USB radio:** you can upload your own firmware (a Linux program) when adding it; add-on 1.0.8.
- **Debug logs:** the switch in the panel stays on after a restart, so the log covers the integration start.
- **After a restart:** battery, voltage, channel usage and other readings show the last value; if nothing new arrives within 3 hours they disappear.
- **Switching devices:** the tab reloads; before, Settings could show the previous device and save to the new one.
- **Several devices:** charts on the Radio tab show each device's own data and fill in even when you collect no nodes for it.
- **Clickable node badges:** sender, relay and receiving-node badges open the node details.
- **Phone:** an enlarged screen on iPhone returns to normal when you come back, and a stuck refresh after returning from the background restarts by itself.
- **Badges and hops:** narrower node badges and the same rabbit as in the node list for hops in messages.
- **Bottom of message bubbles:** as in the app — SNR and RSSI, or hop count with bars and a relay badge; your own show a coloured status icon and text.
- **Relay names:** the relaying node is picked as in the app (nearest, most recently heard), so a name shows instead of a number like 0x3f.
- **Node short-name badges:** now a fixed width everywhere.
- **Pin and part labels:** in the full-screen device picture a list button shows the descriptions (where we have them), with a note that they are for guidance only. New drawings from the app.
- **Full-screen device picture:** zoom with buttons, two fingers or the mouse wheel and drag to move, as in the app.
- **Last heard in the node list:** grey for nodes not heard for 2 hours or more.
- **Device pictures:** a switch in MT_SW features (as in the app) — the device in its case or the bare board (RAK4631, Heltec V3, T114).
- **Panel after returning from the background:** data is loaded again when you come back to the app or browser, and if Home Assistant leaves a blank screen the page reloads itself.
- **Log errors fixed:** a node seen under both its old and new number no longer creates duplicate entities; reloading the integration and updating the panel with the page open no longer report errors.
- **Removed settings that did nothing:** fields a radio with MT_SW_FIRMWARE does not use (MQTT JSON output, “Always point north”, triple click, the GPS switch replaced by GPS mode, the canned message switch and input source). The “Screen” page shows only for a radio with a touch screen.
- **Closer to the app:** one Sniffer source choice (off / radio / MQTT) with a warning; cleanup queue as node chips; legacy text message in Meshbeacon; radio file list in Device settings; log tabs like the app.
- **Settings like the app:** Import and Export configuration right on the settings list; Sniffer with save, settings and delete icons on top; node database cleanup with switches and sliders; tabs in Debugging; node ID, hardware model and status message under “User”; missing encoder events and fixed fields in canned messages.
### Improved
- Our device pictures in the panel: a thumbnail in the node list and a drawing in the node details that enlarges like in the app, and a plain larger drawing on the radio update screen that, with the name, follows a manually picked model; the device list as in the app (only a version choice for the original firmware), stable and alpha versions as in the app; the device version and original releases as three numbers only (e.g. 2.8.2), our releases by their full name; the pictures are part of the integration, nothing is fetched from the internet. The web client shows the same pictures. New and improved drawings from the app (boards in their cases, Raspberry Pi, more devices to pick by hand when updating); boards sharing one model are told apart by the firmware build name.
- The panel remembers the selected radio when several are connected.
- Bluetooth with a PIN: the radio's fixed PIN can be entered when adding or reconfiguring it (the Bluetooth of the Home Assistant computer, not through a proxy).
- “Access for other programs”: an optional password (8–32 characters) without which a program cannot use the radio. Off by default.
- Holding a node in the list (right click on a computer) opens the node menu as in the app; “Open mesh view” shows the terrain panorama facing the node.
- Settings laid out like the app: “Configuration”, “Backup and restore”, “Administration” and “Advanced” sections; on every radio and module screen the cards and fields follow the app's order; “Funkcje MT_SW” split into the same sections. SOS in Funkcje MT_SW opens its settings directly (channels, nodes, message, repeating, receiving, history, hold time). The settings search finds our features; “Mesh Link Planner” opens the planner; dead shortcuts and the GitHub report button are removed.
- SOS: the missing options from the app — a text per recipient, notification of answers, alarm after a second SOS, quiet hours, siren / bell / silent, history removal and export, “Tap” and 1 s, choice of tabs with the SOS button. The settings have the big SOS button as in the app, and nodes are shown with their badges.
- MT_SW_FIRMWARE settings (local statistics in Telemetry, activity status in User) are always visible; without v3 they are greyed out, with the same explanation as in the app.
- Messages like the app: unread count on every channel and conversation and on the “Messages” tab, a “New messages below” line with the chat opening there, a new input field (grows to three lines, counter near the limit, “Schedule” button above). On a phone the keyboard Enter makes a new line; the button sends.
- Chat like the app: a round scroll-to-bottom button (name and count from 10 new), “Today” and “Yesterday” dates, one header for consecutive messages of the same person, a bold, italic, strikethrough, code and link bar, “@” mentions, channel and node colours and “Draft” on the list.
- Chat: swipe a bubble right to reply, select several messages (copy and delete), a “New below” pill while reading older ones, and names after “@” already in the input field.
- Deleted messages and conversations disappear from the open panel right away, without reloading.
- One look for the settings: sections in cards, the same dropdowns, fields and buttons on phone and computer; configuration backup as two rows; node database cleanup on its own page.
- The panel now keeps history for 60 days by default (was 30). A saved value of 30 days is changed to 60 once; other values and a later choice of 30 stay.
- Node details: “Signal quality” like in the app — a chart and one list with packets, node statistics (replacing the former “Packets” category) and Wi‑Fi reports; you can request statistics from the node and save them to a file.
- Position history as cards like in the app, with satellites, speed and heading.
- Zoom buttons of the small map like in the app.
- Charts in node details can be combined or separate, as before.
- New “Saving our radio's data” setting (every 1, 5, 15, 30 or 60 minutes; 15 by default, previously fixed at 30) — for both saving and charts. Only what the radio sends by itself is thinned (each kind of data separately); answers to “Request” are always saved.
- Charts in node details like in the app: several readings on one chart with two axes; tapping a name under the chart shows or hides a reading and the choice is remembered.
- Environment metrics with a Weather / Power switch; power with a channel selector and your own channel names (in this browser).
- Air quality: AQI computed from PM2.5, plus VOC and NOx indexes; PAX with a total line.
- Time ranges in node details like in the app: 24 h by default and only those the data reaches.
- A node's neighbours like in the app: a chart of the neighbour count and mean SNR with the list of reports below; tapping one opens the list with SNR and a “Show on map” button with a minimap (instead of the view on the big map). The neighbors icon in the node list opens the window with the latest packet right away.
- Node details: Traceroute at the top as in the app; each category's history opens on its own screen: the chart on top and one scrollable list of entries below (also for traceroutes and positions).
- Charts for all the remaining readings: wind, rain, light, UV, radiation, distance, weight, soil, IAQ, gas resistance, 1-Wire sensors, power channels 4–8.
- The panel now keeps the history of neighbour lists (who and at what SNR), air quality, host metrics and the PAX counter.
- LoRa USB radios (MeshStick, MeshToad, MeshTadpole, uMesh, Pinedio, PiggyStick or your own file; the app restarts a hung radio, checks that it is the same one and restores damaged settings; model and firmware 2.7.26 or trial 2.8.4 asked when adding, with an example for your own file; the app log shows what happens with the hardware; searching can be cancelled and ends by itself after 5 failures): a new MT_SW_Radio_USB choice when adding a radio installs, starts and connects the app by itself (64-bit Home Assistant OS only).
- New app-like look: colours, node cards in node colours with more data, round gauges for the radio.
- Node cards like in the app: power, packets and resources; one search bar with filters behind an icon.
- Bubbles in node colours; settings on a phone as a list with a back button; channels and web client as tiles; filled charts.
- Node details and on-demand diagnostics in app-like cards; fixed filter menu.
- Node list: gateway first, then favourites and most recently heard; list and details side by side on wide screens.
- Network health like in the app; new layout for settings, remote contacts, GPIO and map bars; signal rating, public key and firmware version for nodes.
- Side menu on a computer; new radio card with gauges and bars; settings menu with icons; coloured badges in messages.
- An “i” icon next to SOS explains signal, hops and battery.
- Network health: new Summary like in the app; node details have a longer, scrollable list of readings and a choice of how long statistics are kept (up to 60 days, admins).
- Node detail metrics like in the app: chart with a legend, scrollable list of readings, an “Info” window with switches, request for new data, CSV export and highlighting a reading on the chart.
- Signal rating and rating colours in Network health follow the app; map zoom buttons match the app style.

### Fixed
- MT_SW_Radio_USB 1.0.7: the app no longer stays in the “starting” state forever.
- The text no longer stays in the input field after sending a message.
- Your own message bubble has all corners rounded the same.
- The “i” icon in the top bar shows help for the open tab and is hidden where there is none.
- The map zoom buttons look the same as on the small map in node details.
- User info and traceroute are gone for your own radio (they did nothing); asking for activity status in the node menu appears only with MT_SW_FIRMWARE.
- Node details: order and names match the app, a Security row, both keys on mismatch, notification mute, metadata refresh and remote node firmware version.
- Node history shows entries like the app (device, environment, power, air quality with AQI, VOC and NOx, PAX, traceroutes, neighbours); traceroutes and neighbour requests are marked as requested, automatic or unanswered.
- Node details and history match the app: only environment, power and air quality have cards; host history shows entries with uptime, CPU, memory, disks, load and user string.
- The “Weather / Power” switch in environment metrics is always visible.
- “Signal quality” and the icons in the corner of a node card now match the app.
- The small map in node details no longer stays on top of open screens and windows.
- Wi‑Fi and Bluetooth signal of nodes with our firmware is now read (previously always empty).
- Voltage and current in environment metrics are named as in the app.
- The neighbour view did not frame the map and showed the whole network instead of just the neighbours.
- A map that fails to load no longer freezes the browser (the panel kept retrying endlessly).
- Network health (including Summary) and neighbor lines on the map rate the signal with the same thresholds as the rest of the panel, following the radio preset.
- Network health: Environment and Traffic no longer show “no data” when there is data; a second tap on the tab returns to the list.
- Node list: evenly spaced SNR, RSSI and rating; the rating is no longer lowered by another node’s noise floor. On a phone, tapping the tab again scrolls to the top.
- Channel entities and notifications stay on their channel when channels are reordered on the radio.
- A burst of messages from automations is no longer lost: texts go to the radio 2.5 seconds apart.
- Hops, signal and the MQTT mark follow received packets; a favorite or ignored mark cleared on the radio is cleared in Home Assistant too.
- A data request or a position without a fix no longer erases known readings; the Client role, zero counters and power without a battery reading are shown correctly.
- With several gateways, actions pick the right one by the channel entity or device.
- Messages: unsent text stays with its conversation, and new messages no longer jump to the end while you read older ones.
- USB radio without a manufacturer name, finishing node setup, the reason for a refused write, the web client proxy and Bluetooth: fixes from upstream.
- Radio update like the app: stable, alpha or local file, connected or other device, model and version, release notes, settings backup on the server with restore, erase after update (not over the network).
- Key backup and restore, new private key, admin keys, time zone from Home Assistant.
- Channels: editing in a window, “Add channel”, drag to reorder, delete.
- Sniffer settings in their own window, route time, network planning tools under shortcuts.
- Module settings like the app: missing fields (telemetry switch, neighbours over LoRa, ringtone, position flags and more), TAK module; 5/10/30 minute shortcuts removed; visible switch outlines.
- In node details: invert the current sign and swap the power/battery indication.
- Signal rating with an icon and colour; online, active, shown and total counts above the node list.
- Tapping the open tab again resets its view.
- Fixed switching tabs in Network health; the “Connected” label is gone from Radio.
- Fixes from the original: messages after reconnecting, direct message to another gateway's radio, recipient in the sent message event, Bluetooth, adding a known gateway, shared notifications of two gateways, port form.
- Adding a node by ID in a window; a button to clear the node search.
- Nodes show every sensor (readings from separate packets are combined); on a computer the list and the details scroll separately.
- Fix for the empty small map in node details on a phone.
- Tapping the online-node count on a card explains it.
- Setting names and descriptions as in the app; latest released firmware shown correctly in node details.

## 2.8.22

Full release: all changes from test releases 2.8.22.test.1–8 (below).

## 2.8.22.test.8

### Fixed
- On-demand diagnostics open right under their button.
- On-demand diagnostics: activity status and LAN statistics have names and descriptions.

## 2.8.22.test.7

### Improvements
- Channels in the radio's order, with numbers.
- The channel note is no longer titled “Node note”.
- Messages: the icon bar above the conversation is now a three-dot menu next to the channel, with labels; “Clear messages” is in that menu too.
- Node details in the app's order, with reading lists under the charts; MT_SW functions as a grouped menu; map with an icon bar, a "Filter map" window and a style list.
- Node details: requests for air quality, host metrics, PAX and user info; node activity notification; latest firmware release shown for the gateway.
- Map: terrain hillshading (off by default).
- Messages and the delivery window look like the app; settings menu in cards with descriptions, two lists side by side on a computer.
- Chats like the app: channel and conversation cards; on a phone the list first, then the chat with icons on top.
- Neighbour count on the node card, a neighbours window and map view; traceroute results in their own window.
- Settings: fields and switches one below another, styled like the app (label on the field border, highlighted switch when on), search in the menu, channels as cards with lock and icons.
- Node details fit on a phone screen and can be closed.
- Node cards show every sensor like the app: wind, rain, light, UV, radiation, distance, weight, soil, IAQ, PAX, power channels, Wi-Fi and Bluetooth signal.
- Map: hikes and signal survey from the gateway position, with GPX export.

### Fixed
- After saving settings it says “Saved to the radio” again.
- Quick replies (lightning) load also right after the panel opens.

## 2.8.22.test.6

### Fixed
- The panel no longer reports an error after an update when the page was not reloaded.
- The wind direction sensor is no longer marked as wind speed.

## 2.8.22.test.5

### Improvements
- Node list: the name sits right next to the short name.

### Fixed
- Saved gateways show in the message details as soon as it opens.

## 2.8.22.test.4

### Improvements
- Node list: the ID sits on the same line as the name.
- Gateway check: a cloud next to the X in the message details window.
- An icon under the message shows how many nodes relayed it.

## 2.8.22.test.3

### Fixed
- The radio update (OTA) screen no longer fails with an error when opened.

### Improvements
- “MT_SW features”: Sniffer, Firmware, Storage, Chat and Debugging unfold in place; other pages have one button that brings you back to the same spot.
- Gateway check: a cloud in the line under the message instead of a menu entry, gateways shown by short name; every check is remembered.
- Settings: the gain correction and the channel QR code sit inside their panels; activity status and local statistics are shown without v3 firmware too (locked).
- Node list: readings on one line with icons (uptime included), activity status as a person icon next to the shield and globe; the “Battery” and “Uptime” columns are gone.
- Messages: tapping the line under the text opens details right away; the trash icon on the bubble is gone (delete is in the message menu).

## 2.8.22.test.2

### New features
- **SOS in the panel** (red button in the top bar): send by holding, repeating that can be stopped, list of answers, audible alarm on a received SOS and the `meshtastic_sos` event for automations. Works both ways with the MT_SW app. It does not replace the emergency number 112.

### Improvements
- Data collection: an “Active” entity for MT_SW_FIRMWARE v3 nodes — it appears by itself once a node sends its activity status.
- Radio update: choose “Our MT_SW / Original” with a list of versions and models, checksum-verified download; a settings backup is saved before updating.
- A “What’s new” window after an update.
- Device actions: save the radio configuration to a file and load it back (without security keys).
- Sniffer: “Load capture” — browse a previously exported JSON file.
- Terrain panorama: “Buildings and forests” option (OpenStreetMap data, up to 3 km).
- Map: track of a chosen node with a range test (colour = signal strength) and GPX export.
- Planner: best place for a node (up to 10 km around a point), plus saving and comparing link results.
- Antenna calculator: “My antennas” — save and restore antenna settings.
- Map: waypoints — receive, add, edit and delete; a “Layers” button: your KML, KMZ and GeoJSON files, terrain hillshade and weather radar (USA only, as in the app).
- Map: filters by hop count and distance from the gateway.
- Terrain panorama: turn and zoom with the mouse (wheel) and fingers.
- Home Assistant no longer waits at startup for the whole node list from the radio: the panel starts right away, the list and node devices follow in the background.
- Messages: emoji reactions are shown under the message, and clicking a bubble opens a bar to add your own.
- Messages: message menu — reply with a quote, copy (also without HTTPS and on iPhone), retry, forward, details and delete.
- Messages: mute a conversation, a channel or a device on a channel (for a time or forever).
- Messages: search inside a conversation with highlighted matches and arrows.
- Nodes: activity status (is anyone at the node) — icon on the list and in the details, an “Active only” filter, sorting by activity, asking for the status and a switch in your radio's settings (MT_SW_FIRMWARE v3). A status change fires the `meshtastic_node_presence` event for automations.
- Settings → Telemetry: your radio's local statistics (extra and extended telemetry and how often to send them; MT_SW_FIRMWARE v3).
- Node diagnostics: LAN statistics (local network address, Wi-Fi or Ethernet, UDP and MQTT; MT_SW_FIRMWARE v3).
- Remote administration: reading a remote node's favorite and ignored lists (MT_SW_FIRMWARE v3).
- Messages: "Fill in from the internet" — a channel can be filled in with messages from public pages (MeshView, lorastats.pl, MeshMap, PotatoMesh) and from an MQTT buffer, marked "from the internet"; "Check on the internet" shows which gateways received a message. Add the sources in Settings → MT_SW functions.
- Messages: "Send later" — at a chosen time, or in a direct chat when the person is available.
- Messages: automatic retry of failed messages (button above the chat) once the mesh is heard again.
- Messages: quick replies (templates) above the text field, with a bell; editable.
- Messages: archive in a Home Assistant folder and download as a file (text, table, Markdown; Settings → MT_SW functions), and a list of what was received in the last 24 hours.
- Messages: your own note about a channel; a red open lock when a private reply came with the channel key only.
- Nodes: node watchdog — when a chosen node stays silent longer than the set time, the panel shows it and fires a `meshtastic_node_silence` event for automations; quiet hours and a test button. Node details show its availability chart for 24 h up to 30 days.
- Weekly network report (Settings → Funkcje MT_SW, off by default): how many nodes were heard in 7 days, how many are active and known — a notification and a `meshtastic_network_report` event.
- Nodes: quick commands `/ping`, `/hello` and `/test` in node details (private, after a key exchange).
- Nodes: a private note about a node (the list search looks through it too) and adding a node to the radio by ID.
- Settings → Security: node color — find a new key with the chosen color and write it to the radio (firmware 2.8+).
- Sharing channels (Settings → Channels) and a contact (node details): a QR code and link in the app's format, made locally.
- Nodes: hop bars, an extra line of readings under the name in the list, and LNA gain correction (your radio in Settings → LoRa, another node's noise floor in its details).

## 2.8.22.test.1

### Improvements
- The log shows which startup step takes too long (helps with startup problems after a restart).

## 2.8.21

### Improvements
- The integration settings have a new item, "Merge devices": suggested pairs with "merge / do not merge" and choosing devices by hand. It replaces "Merge duplicates".
- When a collected node comes back after a key or firmware change as a "new" one with the same name, Home Assistant asks in Settings → Repairs whether to merge the devices. Your data is kept. Before, a new key under the same number removed the old device with its entities.
- The integration and web client icon now matches the app: rounded, with a gradient.
- Panel history is written to disk at most once a minute (less wear on the memory card).
- Map in the dark theme: the standard OpenStreetMap is darkened.
- Error messages in the panel are short; technical details go to the log.
- Polished device and area management windows in the integration options (lists and buttons).

### Licences
- Added the MT_SW copyright line and the full notices of bundled code (THIRD_PARTY_NOTICES.md).

### Names
- The bug and idea forms on GitHub are in Polish and English and link to our repository; the release ZIP is now called `MT_SW_INTEGRATION.zip`.
- Integration settings, action descriptions, the panel and radio update messages now say MT_SW, LoRa or mesh instead of "Meshtastic".

### Fixes
- Leaving the Firmware (OTA) view now stops its background polling.
- Node database cleanup now says that a cleanup is already running or that no criteria were picked, instead of "radio unreachable".
- Sniffer: CSV and JSON export works (the integration used to reject the request).
- The antenna calculator and terrain panorama no longer hide behind an open planner.
- Phone: the node ID in the node table no longer wraps onto two lines.
- A node that changed its number is picked up right away instead of at the hourly refresh.
- Reloading the integration no longer leaves old notify listeners running.
- Services and notifications that send a message now report a failure, and split long text into parts like the panel does.
- Actions on nodes (message, position, telemetry, traceroute) no longer fail at random when a device is selected.
- Home Assistant no longer warns about the deprecated UNDEFINED alias at startup.
- The connection status entity shows "Disconnected" while the radio link is down (it used to always say "Connected").
- When the radio stays unreachable for 10 minutes the integration now really reloads and reconnects (it used to fail with an error).
- iPhone: the panel fits the screen and the message field is visible without scrolling.
- The merge question also appears when the "new" node has already been added to data collection. If you agree, the old device stays and the separate device of the new one disappears.
- On a phone the map opens showing the whole local network (a distant node widens the view only when a link line is drawn to it).
- The panel shows the icon next to the button that opens the web client.
- A channel number outside the list gives a clear error instead of a crash.
- Two gateways starting at once no longer cause an error when the panel is added.
- A cancelled request to the radio no longer leaves tasks running.
- The list of recognised USB devices no longer has duplicates.
- The setup form keeps the entered address after an error and shows the error for discovered radios too.
- A node's position is visible as soon as it is added.
- Incomplete node data (no name or ID) no longer breaks the integration.
- Stale environment readings are cleared when a node stops reporting them.
- Refreshing and options no longer hang forever when the radio does not answer.
- Cancelling work (e.g. after a timeout) now works and leaves no hanging operations.
- TCP server: a program that does not keep up is disconnected and no longer stalls the others.
- A settings download interrupted at startup is no longer treated as successful.
- No request for radio data waits forever when the radio does not answer.
- Data collection works on older Home Assistant versions (linking devices to the gateway).
- Web client: MT_SW name in all texts, gold buttons in the light theme, fixed header on phones, problem reports go to the integration repository.
- Integration settings: the device and area windows no longer log an error; the name is shown in the window text.
- After installing a new build (including a test build with the same number) phones and browsers load the new panel right away.
- Phone: the version number in the panel settings no longer stretches the sub-tab bar.
- iPhone: the empty strip above the panel header is gone, and the message field and Send button are no longer cut off at the bottom.
- Automatic cleanup no longer removes nodes just because the radio recorded no time for them, and no longer shows a “last check” that never happened.
- A node removed in the panel (or by database cleanup) disappears together with its Home Assistant device and entities, also when several are removed one after another.
- A node is no longer shown as heard “very long ago” when the radio does not know the time.
- A node that has not introduced itself yet (e.g. heard only on a secondary channel) appears at once instead of after the next reconnect.
- A node name change is visible right away.
- Message confirmations in the panel no longer get lost and show up at once; the message box no longer waits for the recipient, and a message sent without asking for confirmation no longer shows a false error.
- Messages sent without asking for confirmation (e.g. from automations) now travel further than the direct neighbours.
- Bluetooth: a radio without a PIN connects without forced pairing; pairing happens only when the radio asks for it.
- A broken packet no longer stops reception, and after a lost link sending no longer hangs on a “full queue”.
- A program connected to the TCP server can no longer disconnect Home Assistant from the radio.
- Air quality sensors now update live and have the correct classes (PM1.0, PM10) and particle count unit.
- A node that does not report a hardware model no longer breaks data collection.

### Security
- Channel keys are given to administrators only by default; the panel can change this to all users.
- Radio passwords and keys no longer reach logs, Home Assistant events or the sniffer log.
- In CSV exports (network health, sniffer, planner) names and messages from the radio are no longer treated as formulas by spreadsheets.
- Node names received over the radio are shown on the map as plain text and can no longer run code in the panel.
- The Wi-Fi password, private key, MQTT password, Bluetooth PIN and channel keys are no longer stored in entity attributes or in the diagnostics file.

### New features
- Updated protocol definitions (protobufs 2.8.4 plus the new on-demand statistics fields, as in the app), groundwork for future features.
- New web client version (new screen layout and step-by-step radio setup) with our colours and Polish translation.
- New integration settings: separate windows for enabled parts, devices and areas; a device can be renamed and moved between areas.
- Choice of collected entities for every device; unticked ones are removed after 60 days.
- Turning a part on or off no longer restarts the others, and the web client also works without data collection.
- The panel shows messages replayed by a Store & Forward node (marked “replayed”); automations do not react to them.

## 2.8.20

### New features
- "Network health" tab with metric tabs, rankings, node groups and distributions.
- Terrain panorama and antenna calculator in the Map tab.
- "MT_SW features" in Settings, "Support the project", log collection and bug reports.
- "Manage devices" and "Manage areas" windows in the integration options.
- Quick commands /ping, /hello and /test in remote administration.

### Improvements
- Data collection works independently of the panel; the number of history days is set in the panel (up to 60).
- A node that changes its number keeps collecting on the same device.
- MT_SW web client on a newer upstream version, fully translated into Polish.
- Protobufs 2.8.2.

### Fixes
- Timed disconnect from the radio and over-the-air (OTA) update.

## Earlier versions

### New features
- Own sidebar panel: radio, messages, nodes, map, neighbors, sniffer and radio settings.
- Mesh Link Planer in the Map tab.
- Sniffer with decryption and full packet decoding.
- Noise floor and device memory sensors, neighbor info support.
- Radio node database cleanup and merging of devices after a number change.
- Own MT_SW icon, logo and colours.

### Improvements
- Nodes and entities are identified by public key.
- Node filter changes apply without reloading the integration.
- The planner downloads large areas in pieces.

### Fixes
- Reconnecting after a radio restart and after a USB drop.
- Saving radio and channel settings no longer resets other fields.
- Removing a node from the radio's database.
- Duplicate entities, orphaned devices and slow Home Assistant startup.

---

Meshtastic® is a registered trademark of Meshtastic LLC. This project is not affiliated with or endorsed by Meshtastic LLC.
