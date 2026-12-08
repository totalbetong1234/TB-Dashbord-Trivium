# TB Dashbord – Trimble Connect prosjekt-extension

Egen fane «Dashbord» i prosjektmenyen til venstre i Trimble Connect, utenfor 3D-visningen. Dette er et forslag fra Total Betong, og innholdet avtales etter hvert.

## Installasjon (krever prosjektadministrator)
Gå til **Innstillinger** → **Apps & Capabilities** (Extensions) → **+ Add Custom**, og lim inn
`https://totalbetong1234.github.io/TB-Dashboard/manifest.json`

## Farger (Total Betong)
- **Oransje** – støpt (Støpe dato er passert)
- **Blå** – planlagt støpedato (Støpe dato fram i tid)
- **Hvit** – bare planlagt periode (Planlagt start/slutt, ingen støpedato ennå)
- **Grå** – uten dato

## Innhold (v0.2.0, testfase Jåtunparken)
- **Nøkkeltall:** betong totalt, støpt, planlagt støpedato (med neste 14 dager) og bare planlagt periode / uten dato. Stål og isolasjon holdes utenfor, etter samme regler som TB Betong Jåtunparken.
- **Betong per uke:** m³ etter Støpe dato. Elementer med bare planlagt periode fordeles jevnt over perioden (hvite søyler). Har kapasitetslinje og tabellvisning.
- **Neste støp:** støpedatoer de neste 14 dagene, med konstruksjonstype.
- **Støpt per konstruksjon:** hvor mange og hvor mye av hver type som er støpt (fundamenter, søyler, vegger, dekker …). Typen kommer fra RefCompClass, ellers fra IFC-klassen. Ukjente koder vises med koden.
- **Mengde per PK-kode:** m³ per PK-kode, fordelt på status.
- **Støpt per måned per PK-kode:** grunnlag for avregning. Kan lastes ned som CSV (Excel).
- **Plan mot faktisk:** for hver planlagte periode vises m³, % støpt, siste støp og om den ble ferdig i tide.
- **Konstruksjons del / Milepæler:** vises bare når feltene har verdier.
- **Forslagskort:** Bestillinger, Bemanning mot plan og Åpne saker. Innholdet avtales.

## Data
Tallene kommer fra **TB Planlegging v1.3** (3D-panelet). Det lagrer et øyeblikksbilde per prosjekt i nettleseren hver gang det leser eller lagrer.
- Åpne TB Planlegging i 3D-visningen minst én gang, i samme nettleser og samme prosjekt. Trykk deretter **Oppdater** i dashbordet.
- Finnes det ikke noe øyeblikksbilde, viser dashbordet tydelig merkede **eksempeldata**.

Ingen data sendes ut av Trimble Connect.

## Versjoner
- v0.1.0 – første forslag.
- v0.4.1 – «Støpt per måned per PK-kode» bruker bare **Støpe dato**: det som er støpt i hver måned, til og med i dag. Feltet Avregning brukes ikke lenger. Excel-arket heter nå «Støpt per måned».
- v0.4.0 – eksport, pluss diagnose (v0.3.1) og ingen hopp til fanen når prosjektet åpnes (v0.3.2).
  - **Excel:** arkene Oppsummering, Per uke, Per konstruksjon, Per PK-kode, Avregning per måned, Neste støp og Elementer. Passer som historikk ved hver avregning.
  - **PDF:** et bilde av dashbordet på A4, uten knapper og forslagskort, med sideskift mellom kortene. Teksten i PDF-en er et bilde og kan ikke søkes i.
  - Filnavnet blir `<Prosjekt>_Dashbord_<ÅÅÅÅ-MM-DD>`. Bibliotekene hentes fra cdnjs når du trykker på knappen: SheetJS 0.18.5, html2canvas 1.4.1 og jsPDF 2.5.1.
- v0.3.0 – bruker bare settene prosjektet allerede har.
  - «Støpt per måned per PK-kode» kan vises etter feltet **Avregning** (standard når feltet finnes) eller etter Støpe dato. Avregning tåler månedsnavn som «Feb 26» og «27 Januar».
  - «Plan mot faktisk» og det hvite feltet for planlagt periode vises bare når prosjektet har planlagte datoer. Ellers viser det fjerde nøkkeltallet «Uten støpedato».
- v0.2.0 – Total Betong-farger, støpt per konstruksjon, mengde per PK-kode, støpt per måned per PK-kode (CSV), plan mot faktisk. Krever TB Planlegging v1.3.
