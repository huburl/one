# huburl/one, mots de passe à usage unique (`huburl.github.io/one`)

**huburl/one** partage un mot de passe, une clé d’accès ou toute information sensible par un lien
qui ne peut être ouvert **qu’une seule fois** : après lecture, le contenu est détruit, pour tout
le monde, y compris pour vous. C’est le troisième outil de la famille **huburl**, à côté de
[`manage`](https://github.com/huburl/manage) et [`-`](https://github.com/huburl/-) (liens courts)
et de [`paste`](https://github.com/huburl/paste) (pastebin) — les quatre dépôts partagent le même
projet Firebase.

Site statique en JavaScript natif (pas de framework, pas de build) + Firebase (Auth et Firestore
uniquement).

## Chiffrement de bout en bout (zero-knowledge)

Contrairement aux liens courts de `manage`, le contenu d’un secret **n’est jamais lisible par le
serveur** :

1. À la création, le navigateur chiffre le texte (AES-GCM 256 bits) avec une clé aléatoire de 32
   octets générée localement.
2. Seul le **chiffré** (`ciphertext`, `iv`) est envoyé à Firestore. La clé de déchiffrement ne
   voyage que dans le **fragment de l’URL** (après le `#`, ex. `?s=ID#k=CLÉ`) : les fragments ne
   sont jamais transmis au serveur, ni par le navigateur, ni dans les journaux d’accès.
3. En option, un **mot de passe** supplémentaire peut être exigé : il sert de second facteur
   dérivé par PBKDF2 (150 000 itérations). Il faut alors connaître à la fois le lien et le mot de
   passe pour déchiffrer.
4. À la première lecture réussie, le document est **supprimé** de Firestore. Un mot de passe
   erroné ne détruit rien : seule une lecture réussie brûle le secret.

Conséquence assumée : **si le lien est perdu, même le créateur ne peut pas récupérer le
contenu.** Ce n’est pas un défaut, c’est la garantie de confidentialité du produit — dites-le aux
utilisateurs dans votre documentation interne.

## Fonctionnalités

- Création sans compte obligatoire : partage anonyme possible, comme la plupart des outils
  équivalents (Privnote, onetimesecret…).
- Connectez-vous (Google) pour garder une trace de vos secrets **en attente** dans « Mes
  secrets » : étiquette privée, date de création/expiration, statut (en attente / lu / expiré),
  et **révocation** avant lecture — sans jamais pouvoir revoir le contenu.
- Expiration même si le lien n’est jamais ouvert (10 min à 30 jours).
- Mot de passe additionnel optionnel.
- Page de lecture : confirmation explicite avant révélation (« Révéler le secret »), pour éviter
  toute lecture accidentelle sur un écran partagé.

## Structure

```
one/
├── index.html             # création, révélation (?s=ID#k=CLÉ) et tableau de bord
├── manifest.webmanifest
├── sw.js                  # service worker : coquille statique en cache (installation PWA,
│                          # ouverture hors ligne) — ignore toute requête vers Firebase
├── firebase.json          # déploiement des règles et index Firestore uniquement
├── .firebaserc
├── firestore.rules        # règles du PROJET — valent pour les quatre dépôts huburl
├── firestore.indexes.json
├── css/
│   └── style.css          # ⟷ partagé avec paste/
├── js/
│   ├── firebase-config.js # configuration + adresses des quatre dépôts    ⟷ partagé
│   ├── firebase.js  auth.js  utils.js                                    ⟷ partagés
│   ├── crypto.js          # chiffrement AES-GCM / PBKDF2 (propre à « one »)
│   ├── secrets.js         # accès Firestore (secrets/, secretMeta/)
│   └── app.js             # logique de l'application
└── icons/
```

**Fichiers partagés** entre `one` et `paste` (et, pour les trois premiers, avec `manage`/`-`) :
`js/firebase-config.js`, `js/firebase.js`, `js/auth.js`, `js/utils.js`, `css/style.css` et
`firestore.rules` doivent rester identiques dans tous les dépôts concernés. Après une
modification, recopiez-les.

## Mise en place

### 1. GitHub

Créez le dépôt **`one`** dans l’organisation `huburl`, poussez ce dossier, puis *Settings → Pages
→ Deploy from a branch → `main` / `(root)`*. Vérifiez que `https://huburl.github.io/one/` affiche
la page de création.

### 2. Firebase (même projet `urlhub-f4ef0` que les autres dépôts huburl)

1. **Authentication → Sign-in method** : Google doit déjà être activé (fait pour `manage`).
2. **Authentication → Settings → Authorized domains** : `huburl.github.io` doit déjà y figurer.
3. **Firestore** : déployez les règles depuis ce dossier (ou n’importe quel autre dépôt huburl,
   le fichier `firestore.rules` est identique partout) :
   ```
   firebase deploy --only firestore:rules,firestore:indexes
   ```
   ⚠️ Si `manage` a déjà déployé ses propres règles, **remplacez son `firestore.rules`** par
   celui-ci (surensemble complet) avant de redéployer, sinon les collections `secrets` et
   `secretMeta` resteraient fermées.
4. **Effacement automatique (recommandé)** : Firestore → *Time-to-live* → *Create policy* →
   collection **`secrets`**, champ **`purgeAt`**.

### 3. Adresses

Dans `js/firebase-config.js` (des quatre dépôts), vérifiez :

```js
oneUrl: "https://huburl.github.io/one",
```

## Modèle de données

- `secrets/{id}` (**public**, chiffré) : `ownerId` (nul si créé anonymement), `ciphertext`, `iv`,
  `hasPassphrase`, `expiresAt`, `purgeAt`, `createdAt`. Supprimé à la première lecture.
- `secretMeta/{id}` (**privé**, créé seulement si connecté) : `ownerId`, `label`, `hasPassphrase`,
  `expiresAt`, `burnedAt` (posé automatiquement dès que `secrets/{id}` est détruit), `createdAt`.

## Lancer en local

```
npx serve .        # puis http://localhost:3000/
```

## Limites connues

- Le service worker met en cache les fichiers statiques (`css/`, `js/`, icônes) : après une
  modification de l’un d’eux, incrémentez `CACHE` dans `sw.js` (ex. `huburl-one-v2`) pour que les
  appareils qui ont déjà installé l’application reçoivent la nouvelle version.
- Pas de récupération possible en cas de lien perdu (voir plus haut — c’est volontaire).
- Un secret créé anonymement n’apparaît dans aucun tableau de bord : notez son statut vous-même.
- Dépendances CDN : SDK Firebase 10.12.2, Google Fonts.
