# yt-music-reset

Browser console scripts to bulk unlike songs, remove albums, and unsave or delete playlists in YouTube Music.

I imported my music twice by mistake and ended up with duplicates. I wrote these scripts to start over.

> [!WARNING]
> These scripts can remove originals too. Deleting a playlist you own also deletes it from regular YouTube.

| Page | Script | Starts |
| --- | --- | --- |
| [Liked Music](https://music.youtube.com/playlist?list=LM) | [unlike-songs.js](unlike-songs.js) | After confirmation |
| [Playlists](https://music.youtube.com/library/playlists) | [remove-playlists.js](remove-playlists.js) | Immediately |
| [Albums](https://music.youtube.com/library/albums) | [remove-albums.js](remove-albums.js) | Immediately |

## Keep specific playlists

**No custom exclusions are set by default.** The script skips built-in lists such as Liked Music and Watch Later.

1. Open each playlist to keep. Copy everything after `list=` up to the next `&` or the end of the URL. For example, `?list=PL_EXAMPLE_01&si=abc` gives `PL_EXAMPLE_01`.
2. Replace `const keep = [];` in your local copy of `remove-playlists.js` with your own IDs in this format.

```js
const keep = ["PL_EXAMPLE_01", "PL_EXAMPLE_02"];
```

## Run

1. Open the matching page above in English on desktop. Check your account.
2. Review and copy the full script, including any edits to `keep`.
3. Open Chrome's Console with `Ctrl+Shift+J` or `Cmd+Option+J` on Mac. Paste and press **Enter**.
4. Run one script at a time. Press **Esc** on the page to stop. Refresh to verify.

## How it works

Each script scrolls to load items, checks their IDs, and clicks the page controls from the bottom up.

- **Liked Music** preselects all liked songs. Uncheck any to keep, then confirm to unlike the rest.
- **Playlists** skips excluded and unrecognized IDs, unsaves others' playlists, and automatically confirms matching deletions for yours.
- **Albums** checks each album's menu and clicks **Remove album from library**. Separately saved songs may remain.
