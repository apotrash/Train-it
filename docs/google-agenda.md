# Connecter Google Agenda

Chaque personne utilise son propre projet Google, gratuit et réservé à son compte. Compter une dizaine de minutes, une seule fois.

1. Ouvrir [la page d'aide de Google](https://support.google.com/cloud/answer/15544987), partie « Personal mode », et suivre le lien vers la page de création. Choisir **Personal** : ce mode n'accepte que ton compte, sans vérification ni accès qui expire au bout de 7 jours. Ce choix ne se change pas ensuite.
2. Type d'application : **Desktop app** (application de bureau).
3. Copier l'ID client et le code secret. Google n'affiche le code secret en entier qu'une seule fois.
4. Dans le même projet, chercher **Google Calendar API** dans la bibliothèque d'API et l'activer.
5. Dans Train-it : Réglages, Connexions, Google Agenda, **Connecter**. Coller les deux valeurs, puis donner l'accès dans le navigateur.

Pour lire un autre agenda que le principal, copier son identifiant dans Google Agenda : paramètres de cet agenda, « Intégrer l'agenda », « ID de l'agenda ».

Train-it ne demande que la disponibilité (`calendar.freebusy`). Les identifiants et l'accès restent dans le trousseau du Mac, jamais dans la base, la sauvegarde ou ce dépôt.
