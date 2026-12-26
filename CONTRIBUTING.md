# Współpraca / Contributing

[🇵🇱 Po polsku](#po-polsku) · [🇬🇧 English](#english)

---

## Po polsku

MT_SW_INTEGRATION to nasza integracja (niezależny fork, patrz [README.md](README.md)). Błędy i pomysły możesz zgłosić:

- na GitHubie: [nowe zgłoszenie](https://github.com/MT-SW/MT_SW_INTEGRATION/issues/new/choose),
- przez nasze kanały: lokalne grupy, Discord, WhatsApp, Signal albo sieć mesh.

### Dobre zgłoszenie błędu

- krótko: co się dzieje,
- kroki, jak to powtórzyć,
- czego się spodziewałeś, a co się stało,
- logi (w panelu: Ustawienia → Inne → Debugowanie) bez haseł i kluczy.

### Zmiany w kodzie

1. Zrób fork i gałąź od `main`.
2. Po zmianie zaktualizuj [README.md](README.md) i [CHANGELOG.md](CHANGELOG.md) (po polsku i angielsku).
3. Sprawdź styl kodu: `scripts/lint` ([Ruff](https://docs.astral.sh/ruff/)).
4. Przetestuj zmianę i wyślij pull request.

Środowisko testowe: kontener dla Visual Studio Code z gotowym Home Assistantem i plikiem [`configuration.yaml`](./config/configuration.yaml). Projekt powstał na szablonie [integration_blueprint](https://github.com/ludeeus/integration_blueprint).

### Licencja

Wysyłając zmiany, zgadzasz się, że będą na [licencji MIT](LICENSE), tak jak cały projekt.

---

## English

MT_SW_INTEGRATION is our integration (an independent fork, see [README.md](README.md)). You can report bugs and ideas:

- on GitHub: [new issue](https://github.com/MT-SW/MT_SW_INTEGRATION/issues/new/choose),
- through our channels: local groups, Discord, WhatsApp, Signal or the mesh network.

### A good bug report

- a short summary of what happens,
- steps to reproduce,
- what you expected and what actually happened,
- logs (panel: Settings → Other → Debugging) without passwords or keys.

### Code changes

1. Fork the repository and branch from `main`.
2. Update [README.md](README.md) and [CHANGELOG.md](CHANGELOG.md) (Polish and English).
3. Check the code style: `scripts/lint` ([Ruff](https://docs.astral.sh/ruff/)).
4. Test your change and open a pull request.

Test environment: a Visual Studio Code dev container with a ready Home Assistant instance and [`configuration.yaml`](./config/configuration.yaml). The project is based on the [integration_blueprint template](https://github.com/ludeeus/integration_blueprint).

### License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE), like the whole project.
