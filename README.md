# Telecomando

Controlla il tuo PC Windows dal telefono: mouse, tastiera, schermo in diretta, volume, scorciatoie, appunti e spegnimento. Sul telefono non si installa niente: è una pagina web da aggiungere alla schermata Home.

![Quattro pagine dell'app: touchpad, schermo del PC, tastiera e audio](immagini/pagine.webp)

## Installazione

Ti servono un PC con Windows 10 o 11 e un telefono. È pensato per iPhone; su Android dovrebbe andare, ma non è stato provato.

### 1. Installa Python sul PC

Apri il **Terminale** di Windows e incolla:

```powershell
winget install Python.Python.3.12
```

Se ce l'hai già, basta la versione 3.11 o una più nuova. Non servono altri pacchetti.

### 2. Installa Tailscale sul PC e sul telefono

[Tailscale](https://tailscale.com/download) è gratuito per uso personale. Collega i tuoi dispositivi tra loro con una rete privata e cifrata, così il telecomando funziona anche fuori casa.

```powershell
winget install Tailscale.Tailscale
```

Sul telefono scaricalo dall'App Store o dal Play Store. Poi entra **con lo stesso account** su tutti e due e lascialo acceso.

Non vuoi usarlo? Puoi passare dal Wi-Fi di casa: vedi [Senza Tailscale](#senza-tailscale).

### 3. Scarica il telecomando

In alto in questa pagina premi **Code**, poi **Download ZIP**. Estrai la cartella in un posto dove resterà, per esempio in Documenti.

Con Git, invece:

```powershell
git clone https://github.com/AlessandroLoVerso/telecomando.git
```

### 4. Avvialo

Apri la cartella e fai doppio clic su **Avvia telecomando.bat**. Si apre una pagina con un QR.

- Se compare «PC protetto da Windows», premi **Ulteriori informazioni**, poi **Esegui comunque**.
- Se Windows chiede se Python può comunicare in rete, premi **Consenti**.

### 5. Collega il telefono

1. Inquadra il QR con la fotocamera e apri il link.
2. In Safari premi **Condividi**, poi **Aggiungi alla schermata Home**. Da lì si apre a schermo intero.

Fatto. Dalla stessa pagina sul PC (<http://127.0.0.1:47800/pc>) puoi farlo partire insieme a Windows, cambiare il codice o chiuderlo.

### Senza Tailscale

Nella pagina col QR spunta **Accetta anche dal Wi-Fi di casa, senza Tailscale**. Funziona solo quando telefono e PC sono sulla stessa rete, e i dati passano **senza cifratura**: fallo solo su una rete di cui ti fidi, mai su un Wi-Fi pubblico.

### Se qualcosa non va

| Problema | Cosa fare |
| --- | --- |
| «python non è riconosciuto» | Chiudi e riapri il Terminale, o riavvia il PC dopo aver installato Python |
| Il telefono non trova il PC | Controlla che Tailscale sia acceso su tutti e due, con lo stesso account |
| Tailscale è acceso ma non si collega | In Windows cerca «Consenti app tramite Windows Firewall» e controlla che Python sia spuntato |
| «Questo codice non vale più» | Inquadra di nuovo il QR dal PC |
| Non parte | Guarda l'errore in `dati/diario.txt` |

Per aggiornarlo, chiudilo dalla pagina sul PC, sostituisci i file tenendo la cartella `dati` e riavvialo. Per toglierlo, leva la spunta dell'avvio automatico, chiudilo e cancella la cartella.

## Il touchpad

| Gesto | Cosa fa |
| --- | --- |
| Un dito | Muove il puntatore |
| Un tocco, due tocchi | Clic, doppio clic |
| Tocca e ritocca tenendo giù | Trascina |
| Due dita | Scorre; un tocco fa clic destro; il pizzico fa zoom |
| Tre dita | Su: tutte le finestre. Giù: desktop. Di lato: cambia app. Un tocco: clic centrale |

Sotto il touchpad scegli la velocità: Preciso, Normale, Veloce o Turbo. In PC › Sensibilità le regoli tutte insieme.

**Tastiera** apre quella del telefono, con dettatura e correzione: quello che scrivi appare subito sul PC.

Ctrl, Maiusc, Alt e Win: un tocco vale per il tasto dopo, due tocchi lo tengono premuto, il terzo lo toglie.

## Lo schermo

La pagina **Schermo** mostra lo schermo dove sta il puntatore. Un tocco fa clic in quel punto, tenere premuto fa clic destro, trascinare scorre la pagina. Con due dita, o con «Ingrandisci», si guarda da vicino: allora un dito sposta la vista. Il touchpad sotto funziona come sempre. Girando il telefono lo schermo occupa tutto.

L'audio non passa. Video protetti (Netflix e simili) e alcuni giochi a schermo intero possono apparire neri.

## I temi

Il tondino in alto a destra apre i temi: Maiolica, Onde, Blocchi, Terminale, Filamento, Gelato e Gatto. Ognuno ha i suoi colori, i suoi tasti e un disegno che si accende sotto le dita.

![I temi Blocchi, Gatto e Filamento](immagini/temi.webp)

Per aggiungerne uno servono un blocco di colori in `web/temi.css` e un disegno in `web/temi.js`.

## Cosa non può fare

- Sbloccare il PC o rispondere alle richieste di amministratore: Windows accetta solo la tastiera vera.
- Comandare le finestre aperte come amministratore (per esempio Gestione attività). Il telefono avvisa quando succede.
- Accendere il PC da spento o svegliarlo dalla sospensione.

## Sicurezza

Chi ha il codice comanda il PC e ne vede lo schermo, quindi trattalo come una password.

- Il codice nasce a caso sul tuo PC al primo avvio e sta nella cartella `dati`: **non condividerla**.
- Il telecomando risponde solo a questo PC e ai dispositivi del tuo Tailscale, finché non accendi tu il Wi-Fi di casa.
- Dopo cinque codici sbagliati fa aspettare.
- Se perdi il telefono, premi «Cambia codice» nella pagina sul PC.
- Non esporlo su internet aprendo porte sul router.

## Com'è fatto

Python senza pacchetti da installare, HTML e JavaScript senza librerie. `server/windows.py` muove mouse e tastiera, `server/schermo.py` fotografa lo schermo, `server/web.py` parla col telefono, `web/` è l'interfaccia.

```powershell
python -m unittest discover test
```

```powershell
python telecomando.py --prova
```

Il primo comando fa le prove automatiche; il secondo parte senza toccare mouse e tastiera.

## Licenza

[MIT](LICENSE): puoi usarlo, modificarlo e ridistribuirlo, lasciando il nome di chi l'ha fatto.
