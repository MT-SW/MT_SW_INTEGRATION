# MT_SW_Radio_USB

## Po polsku

Dodatek obsługuje radio LoRa z układem CH341 wpięte w USB komputera z Home Assistantem.

**Potrzebne:** Home Assistant OS 64-bit (ARM, np. Raspberry Pi, albo x86-64) i jedno radio z anteną. **Antenę przykręć przed wpięciem radia.**

**Najprościej:** Ustawienia → Urządzenia i usługi → Dodaj integrację → MT_SW_INTEGRATION → MT_SW_Radio_USB. Integracja zapyta o model radia i wersję oprogramowania, a potem sama doda, zainstaluje, uruchomi i połączy dodatek. Po dodaniu ustaw region radia w panelu (ustawienia LoRa).

**Wersja oprogramowania radia** (zakładka „Konfiguracja”, potem zapisz i uruchom ponownie): `stable` – 2.7.26 (domyślna) albo `alpha` – próbna 2.8.4, która może działać gorzej. Próbna dostaje kopię ustawień radia; zmiany zrobione w niej nie wracają do stabilnej.

`custom` – własne oprogramowanie: wybierz „Własna z pliku” przy dodawaniu radia w integracji i wgraj paczkę `.deb` albo sam program `meshtasticd`, zbudowany na Linuksa (Debian trixie) dla procesora tego komputera. Plik `.bin` na płytki nie zadziała. Plik trafia do `share/mt_sw_radio_usb/`. W już dodanym radiu nowy plik wgrasz w opcjach integracji albo w panelu (Aktualizacja oprogramowania) – dodatek uruchomi się sam. Po ręcznej podmianie pliku uruchom dodatek ponownie.

**Model radia** (zakładka „Konfiguracja”, potem zapisz i uruchom ponownie):

- `auto` – rozpoznaje radio po nazwie zapisanej przez producenta,
- `meshstick` – MeshStick i zgodne (SX1262),
- `meshtoad`, `meshtadpole` – MeshToad / MeshTadpole (E22),
- `umesh_1262`, `umesh_1268` – uMesh 30 dBm,
- `pinedio` – Pinedio USB,
- `piggystick` – PiggyStick (LR1121),
- `custom` – własny plik `radio.yaml` (sekcja `Lora:` jak w plikach meshtasticd) w folderze `addon_configs/…_mt_sw_radio_usb`.

Przykład `radio.yaml` (MeshStick 1262); wcięcia spacjami:

```yaml
Lora:
  Module: sx1262      # układ radiowy
  CS: 0               # wyprowadzenia CH341 połączone z radiem (CS, IRQ, Reset, Busy)
  IRQ: 6
  Reset: 2
  Busy: 4
  RXen: 1             # włączanie odbioru
  DIO2_AS_RF_SWITCH: true
  DIO3_TCXO_VOLTAGE: true   # radio z TCXO
  spidev: ch341       # adapter USB
  USB_VID: 0x1A86
  USB_PID: 0x5512
  SX126X_MAX_POWER: 22      # największa moc w dBm
```

Radia ze swoim oprogramowaniem (port szeregowy) dodaje się bez dodatku, wyborem „Port szeregowy”. Radio działa na standardowym oprogramowaniu, więc funkcje wymagające MT_SW_FW nie są dostępne.

**Gdy nie działa:** otwórz zakładkę „Log” dodatku.

- `No USB radio found` – radio nie jest widoczne: sprawdź wtyczkę.
- `Radio not recognized` albo `LoRa chip did not start` – wybierz model w „Konfiguracji”.
- `Cannot open the USB radio` – wepnij radio ponownie.
- `Different USB radio detected` – wepnij poprzednie radio albo uruchom dodatek ponownie, żeby używać nowego.

Zgłaszając problem, ustaw poziom logów `debug`, uruchom dodatek ponownie, odczekaj 2 minuty i przyślij cały log. Log zawiera wersje, listę urządzeń USB, profil radia i błędy sprzętu, bez numerów seryjnych i treści.

**Przerwanie szukania:** przy dodawaniu radia zamknij okno (X). W dodatku przyciski „Zatrzymaj” i „Uruchom ponownie” działają w każdej chwili. Po 5 nieudanych próbach dodatek przestaje próbować i czeka na zmianę ustawień i restart.

Dodatek sam restartuje zawieszone radio i trzyma kopię ostatnich dobrych ustawień – uszkodzone przywraca.

Kopię ustawień radia robi kopia zapasowa Home Assistanta z zaznaczonym dodatkiem.

## English

This app runs a CH341 LoRa radio plugged into a USB port of the Home Assistant host.

**You need:** 64-bit Home Assistant OS (ARM such as Raspberry Pi, or x86-64) and one radio with its antenna. **Attach the antenna before plugging the radio in.**

**Easiest way:** Settings → Devices & services → Add integration → MT_SW_INTEGRATION → MT_SW_Radio_USB. The integration asks for the radio model and firmware version, then adds, installs, starts and connects the app. Then set the radio region in the panel (LoRa settings).

**Radio firmware version** (Configuration tab, then save and restart): `stable` – 2.7.26 (default) or `alpha` – trial 2.8.4, which may work worse. The trial one gets a copy of the radio settings; changes made there do not go back to stable.

`custom` – your own firmware: choose “Own, from a file” when adding the radio in the integration and upload a `.deb` package or the `meshtasticd` program built for Linux (Debian trixie) for this computer's processor. A `.bin` file for boards will not work. The file is stored in `share/mt_sw_radio_usb/`. For a radio that is already added, upload a new file in the integration options or in the panel (Firmware update) and the add-on restarts by itself. After replacing the file by hand, restart the add-on.

**Radio model** (Configuration tab, then save and restart):

- `auto` – detects the radio by the name stored by its maker,
- `meshstick` – MeshStick and compatible (SX1262),
- `meshtoad`, `meshtadpole` – MeshToad / MeshTadpole (E22),
- `umesh_1262`, `umesh_1268` – uMesh 30 dBm,
- `pinedio` – Pinedio USB,
- `piggystick` – PiggyStick (LR1121),
- `custom` – your own `radio.yaml` (a `Lora:` section as in the meshtasticd files) in the `addon_configs/…_mt_sw_radio_usb` folder.

Example `radio.yaml` (MeshStick 1262); indent with spaces:

```yaml
Lora:
  Module: sx1262      # radio chip
  CS: 0               # CH341 pins wired to the radio (CS, IRQ, Reset, Busy)
  IRQ: 6
  Reset: 2
  Busy: 4
  RXen: 1             # receive enable
  DIO2_AS_RF_SWITCH: true
  DIO3_TCXO_VOLTAGE: true   # radio with TCXO
  spidev: ch341       # USB adapter
  USB_VID: 0x1A86
  USB_PID: 0x5512
  SX126X_MAX_POWER: 22      # maximum power in dBm
```

Radios with their own firmware (serial port) are added without this app, with "Serial port". The radio runs standard firmware, so features that need MT_SW_FW are not available.

**Troubleshooting:** open the app's Log tab.

- `No USB radio found` – the radio is not visible: check the plug.
- `Radio not recognized` or `LoRa chip did not start` – choose the model in Configuration.
- `Cannot open the USB radio` – plug the radio in again.
- `Different USB radio detected` – plug in the previous radio, or restart the app to use the new one.

To report a problem, set the log level to `debug`, restart the app, wait 2 minutes and send the whole log. It holds versions, the USB device list, the radio profile and hardware errors, without serial numbers or contents.

**Cancel searching:** while adding the radio, close the window (X). In the app, Stop and Restart work at any time. After 5 failed attempts the app stops trying and waits for a settings change and restart.

The app restarts a hung radio by itself and keeps a copy of the last good settings, restoring damaged ones.

Home Assistant backups that include this app save the radio settings.
