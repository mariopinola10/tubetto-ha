# Tubetto Server

YouTube e YouTube Music per tutta la casa, senza pubblicità.

## Configurazione
- **github_repo**: `mariopinola10/Tubetto` (lo stesso dell'app).
- **github_token**: lo stesso token dell'app (fine-grained, solo repo Tubetto, *Contents: Read and write*).
  Serve per la libreria sincronizzata e per la configurazione dei client aggiornata in automatico.
- **audio_quality**: `high` (fino a ~256 kbps) o `medium` (~128 kbps).
- **api_key**: lascia vuoto, ne viene creata una (la trovi nel Registro dell'add-on).
- **stream_base_url**: lascia vuoto. Solo se Music Assistant non riesce a leggere gli stream,
  attiva una porta libera in Rete (es. 8789) e metti `http://192.168.1.186:8789`.

## Uso
- **Pannello laterale "Tubetto"** in Home Assistant, anche dall'app Home Assistant sul telefono
  e da fuori casa tramite Tailscale. Niente pubblicità: l'audio passa dal Raspberry.
- **🎧 / 🏠 nella barra in basso**: scegli dove suonare.
  - 🎧 Questo dispositivo: suona nel browser o nell'app che stai usando.
  - 🏠 Stanze: spunta uno o più player di Music Assistant e tocca "Suona nelle stanze scelte".
    Con più stanze, Music Assistant le raggruppa e le sincronizza (se i player lo supportano).

## Note
- I brani mandati in casa sono gestiti da Music Assistant: la coda continua anche chiudendo il browser.
- Se YouTube cambia qualcosa: Impostazioni (⚙) mostra lo stato; il workflow "Salute Tubetto"
  aggiorna i client in automatico ogni 6 ore.

## Tasti volume nell'app sulla TV

Nella configurazione dell'add-on:

- `volume_up`: entità che alza il volume (`button.…`, `input_button.…` o `script.…`)
- `volume_down`: entità che lo abbassa
- `volume_level`: sensore con il livello (facoltativo)

Poi sulla TV: Impostazioni di Tubetto → "Tasti volume". Se restano vuoti o spenti, l'app non mostra i tasti.

## Pulsanti Tubetto nelle dashboard

Con MQTT attivo in Home Assistant compare da solo il dispositivo **Tubetto** (Impostazioni → Dispositivi e servizi → MQTT).
Ogni pulsante agisce sulla stanza scelta in `select.tubetto_stanza`.

```yaml
type: vertical-stack
cards:
  - type: entities
    entities:
      - entity: select.tubetto_stanza
        name: Stanza
      - entity: sensor.tubetto_in_riproduzione
        name: In riproduzione
  - type: horizontal-stack
    cards:
      - type: button
        entity: button.tubetto_riprendi
        name: Riprendi
      - type: button
        entity: button.tubetto_successivo
        name: Successivo
      - type: button
        entity: button.tubetto_ferma
        name: Ferma
  - type: horizontal-stack
    cards:
      - type: button
        entity: button.tubetto_preferiti
        name: Preferiti
      - type: button
        entity: button.tubetto_mix
        name: Il mio mix
```

`entities: false` nella configurazione le disattiva.
