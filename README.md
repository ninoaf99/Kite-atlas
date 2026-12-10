# Kite Atlas

Globe 3D des spots de kitesurf du monde, pensé pour le téléphone.

- **Saison** : 121 spots, saison mois par mois (pleine saison / navigable), filtres par niveau.
- **Vent 7 jours** : prévisions Open-Meteo en nœuds pour tous les spots, heures navigables par jour, orientation du vent par rapport à la plage (onshore, side, offshore).
- **Mode escale** : une ville et des dates ; les spots dans le rayon choisi, leur saison et, à moins de 16 jours, les heures navigables pendant l'escale.
- **Fiche spot** : courbe de vent 7 jours, température de l'eau, vagues, tenue et taille d'aile conseillées, points d'attention.
- **Favoris et carnet de sessions** : stockés sur l'appareil, export et import en JSON.

Site statique sans étape de build : HTML, CSS et JavaScript (modules ES). Ouvrir `index.html` via un petit serveur local (`python3 -m http.server`) pour tester.

## Sources et licences

- Météo, mer, géocodage : [Open-Meteo](https://open-meteo.com), données CC BY 4.0, API gratuite pour un usage non commercial.
- Imagerie au zoom : [EOxCloudless 2025](https://cloudless.eox.at) by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2025), CC BY-NC-SA 4.0 pour un usage non commercial.
- Globe vu de loin : NASA Blue Marble (domaine public), textures d'exemple de [three-globe](https://github.com/vasturiano/three-globe).
- Orientation des plages : calculée depuis les côtes [Natural Earth](https://www.naturalearthdata.com) 1:10m (domaine public).
- Rendu 3D : [globe.gl](https://github.com/vasturiano/globe.gl) (MIT).

Les saisons sont des estimations établies d'après les régimes de vent dominants. Projet personnel, non commercial.
