# MT_SW_Radio_USB

## Po polsku

Dodatek obsługuje radio USB MeshTadpole wpięte w komputer z Home Assistantem.

**Potrzebne:** Home Assistant OS 64-bit (Raspberry Pi lub komputer x86-64) i jedno radio MeshTadpole z anteną. **Antenę przykręć przed wpięciem radia.**

**Najprościej:** Ustawienia → Urządzenia i usługi → Dodaj integrację → MT_SW_INTEGRATION → MT_SW_Radio_USB. Integracja sama doda, zainstaluje, uruchomi i połączy dodatek. Pierwsza instalacja trwa kilka minut i wymaga internetu.

Po dodaniu ustaw region radia w panelu (ustawienia LoRa).

Radio działa na standardowym oprogramowaniu, więc funkcje wymagające MT_SW_FW nie są dostępne.

**Gdy nie działa:** otwórz zakładkę „Log” dodatku.

- `Waiting for MeshTadpole USB` – radio nie jest widoczne: sprawdź wtyczkę.
- `Multiple CH341 SPI devices found` – zostaw jedno takie urządzenie.
- `Different USB radio detected` – wepnij pierwotne radio.

Kopię ustawień radia robi kopia zapasowa Home Assistanta z zaznaczonym dodatkiem.

## English

This app runs a MeshTadpole USB radio plugged into the Home Assistant host.

**You need:** 64-bit Home Assistant OS (Raspberry Pi or x86-64) and one MeshTadpole with its antenna. **Attach the antenna before plugging the radio in.**

**Easiest way:** Settings → Devices & services → Add integration → MT_SW_INTEGRATION → MT_SW_Radio_USB. The integration adds, installs, starts and connects the app. The first install takes a few minutes and needs internet access.

Then set the radio region in the panel (LoRa settings).

The radio runs standard firmware, so features that need MT_SW_FW are not available.

**Troubleshooting:** open the app's Log tab.

- `Waiting for MeshTadpole USB` – the radio is not visible: check the plug.
- `Multiple CH341 SPI devices found` – keep only one such device.
- `Different USB radio detected` – reconnect the original radio.

Home Assistant backups that include this app save the radio settings.
