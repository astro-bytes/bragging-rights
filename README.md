# Bragging Rights

Track who wins every board game and card game you play, for good. Everything is saved in your own Google Sheet, and your whole group can add to it.

There's no server and no build step. The browser signs in with Google and reads and writes a Google Sheet in the person's own Drive, using the `drive.file` permission, which only covers sheets made or picked with this app.

- `config.js`: the Google Cloud project's public IDs. The API key is meant to be public, and is limited to this website.
- `data.js`: turns the sheet into games, players and stats
- `sheets.js`: Google sign-in, Sheets, Drive sharing and the file picker
- `demo.js`: a pretend Google, for the demo and for testing
- `app.js`: the screens

Each group is one sheet with a `Games` tab, a `Players` tab and a tab for each game.

© 2026 Astrobytes. All rights reserved.
