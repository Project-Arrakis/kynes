## Summary

What changed, and why.

## User Impact

What operators or visitors will notice.

## Security Impact

- Data crossing the public boundary (what a visitor can now see):
- Secret handling (keys, tokens, files):
- Network exposure (listeners, outgoing links):
- Settings added or changed (also in `.env.example` and the docs):

## Tests and Evidence

- [ ] `npm test`
- [ ] `npm audit --audit-level=high --omit=dev`
- [ ] No pictures or other game content added, except marker icons listed in `src/map/web/icons/MANIFEST.json` (see `NOTICE`)
- [ ] No real host names, addresses, paths or keys in the change
- [ ] Commit messages have no co-author or AI trailer
- [ ] CHANGELOG updated for a user-visible change
- [ ] A change under `src/map/web` says whether it changes the embedding contract (`docs/embedding.md`): no, or yes with a line starting **Embedding contract:** in the CHANGELOG, for a minor release only

## Known Limitations

What remains incomplete, deferred, or out of scope.
