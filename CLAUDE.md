# Key Shift : notes pour Claude

Interface web perso (pas d'app native, pas de serveur) : on gratte ses accords un par un à la guitare devant le téléphone, l'appli reconnaît chaque accord au micro et le propose, on valide, puis un curseur transpose toute la progression demi-ton par demi-ton, avec l'original affiché à côté et les doigtés de la version transposée.

Un seul utilisateur principal, Chrome sur Samsung Galaxy A36 (Android), portrait 412 × 780. 100 % client, pas de compte, pas d'analytics, UI en français (vouvoiement), pas d'emoji.

Applis sœurs (lecture seule, jamais modifiées d'ici) : What The Freq (https://github.com/jahnitoo/What-The-Freq, la plus proche : micro → AudioWorklet → Web Worker, FFT, notes CC0 Karoryfer) et Holy Pitch! (https://github.com/jahnitoo/octavia, référence du look and feel, du micro, du curseur SafeSlider et des noms de notes).

## Expérience partagée
Mes applications partagent un document d'expérience commun : « XP pour création d'application digitale », https://claude.ai/artifact/SDq6oKBZjYrccqHAzviH3i . C'est un document Claude Docs : le lire et le modifier avec les outils Claude Docs (`read` / `update`), jamais par un téléchargement web ni WebFetch.
- **Début de chaque session** : lire ce document EN ENTIER, en particulier son « Mode d'emploi », avant de proposer quoi que ce soit.
- **Fin de chaque livraison, ou quand l'utilisateur dit « capitalise »** : y ajouter ce qui a été appris, en suivant son Mode d'emploi :
  - ajouter sans rien effacer ni réécrire (une information devenue fausse se corrige par une ligne datée qui la remplace) ;
  - dans la bonne section, préfixé par [Key Shift] ;
  - seulement ce qui servira à une autre app : une décision, un pattern réutilisable, un piège (problème, cause, solution), un chiffre mesuré. Pas de récit de session ;
  - mettre à jour la fiche de l'app dans « Portefeuille » (statut, version, adresse) et ajouter une ligne en haut du « Journal des contributions ».
- **Relire le document juste avant d'écrire** : une autre session a pu le modifier.
- **Aucun secret dans le document** : ni mot de passe, ni clé d'API, ni jeton.
- Si les outils Claude Docs ne sont pas disponibles dans la session : le dire à l'utilisateur et lui donner le texte à ajouter, section par section, prêt à coller.
- Dernière capitalisation : 18/12/2026, v0.1.0 incluse (révision 22 du document).

## Stack
- Vite 5 + React 18 + TypeScript strict, versions exactes. SVG pour les diagrammes de doigtés, pas de bibliothèque.
- Vitest (`tests/*.test.ts`, logique pure), Playwright Chromium headless (`tests/e2e/e2e.cjs`, gabarit 412 × 780, faux micro qui gratte de vrais accords).
- Dev : `vite --host` + `@vitejs/plugin-basic-ssl` (HTTPS pour le micro depuis le téléphone en wifi).
- Prod : GitHub Pages via `.github/workflows/pages.yml` (npm ci, npm test, build, deploy), `base: "./"`. URL : https://jahnitoo.github.io/Key-Shift/
- Pas de `vite-plugin-singlefile` : l'AudioWorklet et le Web Worker restent des fichiers séparés.
- Version (`package.json`), date de build en heure de Paris et commit injectés par `define`, affichés dans l'en-tête.

## Architecture
- `src/theory/` (pur) :
  - `chords.ts` : accords `{ root, minor }`, noms américains (C, F#m, Bb), transposition, tonalité estimée (la tonalité majeure qui contient le plus d'accords, départagée par le premier accord I ou vi, puis le dernier, puis la plus petite armure). L'orthographe suit la tonalité : bémols pour F, Bb, Eb, Ab, Db ; dièses sinon (F# compris). Une progression commençant sur le vi est annoncée en mineur (Am).
  - `voicings.ts` : un doigté par accord (24), ouvert quand il existe, sinon barré forme E ou forme A, le plus bas possible. Les mêmes doigtés fabriquent les accords des tests.
- `src/dsp/` (pur) :
  - `chroma.ts` : reconnaissance. Trames de ~170 ms (8192 à 48 kHz), recouvertes de moitié, Hann, FFT zéro-paddée × 4 ; pics de 70 Hz à 2,1 kHz (40 dB sous le plus fort au plus), interpolation parabolique ; accordage fin par moyenne circulaire (comme What The Freq) ; chromagramme pondéré par l'amplitude ; cosinus avec 24 modèles qui incluent les harmoniques h1 à h6 (0,6^(h−1)) ; bonus de 0,04 si la fondamentale est la basse. Reconnu si score ≥ 0,75 et chromagramme pas plat (≤ 0,85).
  - `strum.ts` : attaques par blocs RMS de 10 ms (au-dessus du seuil ET +6 dB sur le minimum des 60 ms précédentes, 250 ms sans nouvelle attaque) ; segment analysé = de 80 ms à 1,08 s après l'attaque ; regratté plus tôt = on analyse ce qu'on a si ≥ 0,4 s.
  - `fft.ts` : repris de What The Freq.
- `src/audio/` : `ctx.ts` (AudioContext créé dans le clic), `mic.ts` (repris), `capture.worklet.ts` (repris), `engine.ts` + `dsp.worker.ts` (le worker détecte et analyse, renvoie niveau, attaque, résultat).
- `src/lib/` : `prefs.ts` (`keyshift.prefs.v1` : accordage, seuil, écran allumé, micro), `library.ts` (`keyshift.progressions.v1` : progressions nommées, transposition mémorisée par progression ; localStorage suffit, quelques centaines d'octets chacune), `micHelp.ts`, `wakeLock.ts`.
- Écrans : accueil (Nouvelle progression, Mes progressions, Réglages), capture (`#capture`), transposition (`#prog`). Le retour Android revient à l'accueil ; quitter une capture non terminée demande confirmation.

## Choix produit (v0.1.0)
- Majeurs et mineurs seulement (décision de l'utilisateur : « la couleur précise, osef »). Un Am7 sera lu C ou Am, c'est voulu.
- Notation américaine seulement.
- Chaque accord proposé doit être validé ; regratter remplace la proposition ; deux autres candidats en pills + « Autre… » (grille majeur / mineur × 12) pour corriger. « Retirer » enlève le dernier accord validé.
- Réglage « Un demi-ton plus bas » : l'appli nomme les FORMES jouées (son réel + 1 demi-ton) ; transposition et doigtés portent sur les formes.
- Transposition de −12 à +12 : flèches ◀ ▶ d'un demi-ton + SafeSlider ; l'original reste affiché au-dessus, gris ; le transposé en ambre avec sa tonalité et ses diagrammes.
- Pistes NON décidées, à ne pas coder sans accord : capo suggéré (« Capo 3 : jouez en G ») ; plusieurs doigtés par accord ; accords enrichis (7, maj7, sus) ; rythme / durée de chaque accord ; réécoute de la progression ; partage d'une progression ; insérer ou réordonner des accords dans une progression enregistrée.

## Chiffres mesurés (Vitest et Chromium headless, pas le téléphone)
- 24/24 accords reconnus avec de vraies notes de guitare (Karoryfer, Höfner « twang », CC0), aussi à −30 et +30 cents, un demi-ton plus bas, avec bruit à −30 dB, grattage lent (40 ms entre cordes), et à 48 kHz. Les 3 meilleurs candidats contiennent toujours le bon.
- Scores : accords 0,91 à 1 ; bruit blanc 0,64 ; une note seule 0,67.
- Analyse d'un coup : 13 à 34 ms dans le worker. Proposition affichée environ 1,1 s après l'attaque.
- Bundle : 169 ko de JS (55 ko gzip) + worker 5 ko.

## Tests
- `npm test` : théorie, doigtés (chaque doigté contient exactement les 3 notes, fondamentale à la basse), reconnaissance (24 accords × 7 conditions), détection des attaques, stockage.
- `npm run build && npm run e2e` : faux micro qui gratte G D Em Am (vraies notes) ; correction manuelle Am → C ; transposition +1, +3, curseur ; rechargement ; demi-ton plus bas ; micro refusé ; mise en page 412 × 780 et « rien ne bouge ».
- Notes de test : `tests/fixtures/notes/m40.wav` à `m72.wav` (MIDI 40 à 72, 22 050 Hz mono), fabriquées une fois par `scripts/build-fixtures.mjs`. Piège : le `.gitattributes` du dépôt source (« * text eol=crlf ») corrompt les WAV au checkout, extraire par `git cat-file blob`.

## Façon de travailler
- Une version semver par livraison, commit en français (ce qui change + comment c'est testé), push sur `main`, vérifier le run GitHub Actions.
- Réglages du dépôt (Pages, etc.) : pas modifiables par Claude, donner les clics à faire.
- Réponses courtes : ce qui a changé, comment c'est vérifié, quoi tester sur le téléphone.
