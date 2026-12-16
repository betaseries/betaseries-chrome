# BetaSeries pour Chrome

Extension Chrome (Manifest V3) : vos épisodes à voir, votre planning, vos séries et l'activité de vos amis BetaSeries, depuis la barre d'outils.

## Fonctionnalités

- Mes épisodes : épisodes à voir par série, marquer comme vu (avec les précédents), noter, récupéré, copier « Série S01E01 »
- Favoris (en tête de liste), repère de couleur par série (rouge → vert → bleu), séries repliables, filtre instantané
- Planning, Mes séries (grille d'affiches), Activité des amis, Notifications
- Fiches série, saison, épisode, commentaires (lecture et écriture), profils membres, ajout d'amis
- Recherche de séries et de membres
- Compteur sur l'icône (épisodes à voir ou non récupérés), thème clair / sombre

## Technique

- API BetaSeries v3 (`js/api.js`), clé dans les en-têtes, jeton membre obtenu en OAuth 2 (`js/auth.js` : `chrome.identity.launchWebAuthFlow` sur `/authorize`, puis `oauth/access_token`), sans que l'extension voie le mot de passe
- Pas de build ni de dépendance : HTML, CSS et JS natifs
- `js/background.js` : service worker, rafraîchit le compteur via `chrome.alarms`
- Données dans `chrome.storage.local` ; les favoris, repères et la session des versions 1.x (ChromeSeries) sont repris au premier lancement

Pour tester : `chrome://extensions` → mode développeur → « Charger l'extension non empaquetée » → ce dossier.

## Historique

- 2.0.0 : réécriture complète sur l'API v3 et nouveau design
- 1.2.5 : migration Manifest V3, favoris, repères de couleur, filtre, tri (contribution de Kaspou)
- 1.2.4 et avant : ChromeSeries, par Menencia
