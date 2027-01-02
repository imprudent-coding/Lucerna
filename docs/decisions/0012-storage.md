# 0012: Storage of users and campaigns

## Context

Note 0009 chose SQLite and numbered migrations. The entities of note 0004 now need tables. Most of a
campaign changes rarely, but tokens move all the time. One owner must never reach the data of
another, and the schemas will gain fields in every phase.

## Decision

`apps/server/src/storage` is the only place with SQL for this data. Its functions are exported by
`index.ts`, and take the open database first.

### Tables

One table for each kind of entity: `users`, `campaigns`, `scenes`, `creatures`, `monster_templates`,
`tokens`, `explorations` and `sessions`. The entity is JSON in the column `data`. The other columns are the
ids and what a constraint or a query needs.

- **Columns cannot disagree with the JSON.** The owner of a campaign, the scene and the creature of a
  token and the scene of a session are generated from `data` by SQLite. Ids are compared with it by a `CHECK`.
- **The key is `(campaign_id, id)`**, and the foreign keys between tables of a campaign include
  `campaign_id`. So a token cannot refer to a scene of another campaign, and the same id in two campaigns
  is two entities.
- **Deleting** a campaign, a scene or a creature deletes its rows in the other tables. A user who owns
  campaigns cannot be deleted: accounts are disabled.
- **One session for each campaign**, created with it, so a table can always be loaded.
- **User names** are unique by a key: Unicode NFKC, without case, without invisible characters and with
  single spaces. The name itself is stored as written. Changing how the key
  is made requires making all of them again.

### Reading, writing and changes of schema

Every entity passes through `parseEntity` when written and when read.

- **A new optional field, or one with a default,** needs nothing: reading completes older entities.
- **Any other change,** such as a field renamed, removed or required without a default, needs a migration
  that rewrites `data`, with the JSON functions of SQLite. Entities are not upgraded while reading: the code
  would have to know every old form forever.

`test/fixtures/version-2.json` holds entities as version 2 of the database stored them. A test puts them in
such a database, opens it with the current program and reads everything. If a change of schema breaks it, the
fixture is right and a migration is missing. **Never change that file.** A migration that changes the form of
the data adds a fixture of its own.

An entity that is not valid when read throws a `StorageError` with code `unreadable_entity`. The log has its
table, its id and where the problem is, not its content. Nothing is changed or deleted. Lists return the ids of
what they could not read next to the rest, so that one bad campaign does not hide the others. A running table
is loaded whole or not at all.

### Saving

`saveChanges` takes what one command created, changed and deleted, as whole entities and ids, and saves it in one
transaction or not at all. It returns all that changed, with the consequences of what was deleted, for the
server to tell the clients.

**References inside the JSON,** which foreign keys do not see, are checked in the same transaction: the
initiative, the tips of a scene and the creature that an effect follows. When their target is deleted:

| What                             | Becomes                                                                           |
| -------------------------------- | --------------------------------------------------------------------------------- |
| Scene shown by the session       | No scene                                                                          |
| Tips of a scene                  | Deleted                                                                           |
| Scene to prepare (note 0027)     | No scene                                                                          |
| Place in the initiative          | Deleted                                                                           |
| Monster that the players know    | Deleted from the list, which is emptied if the scene shown is deleted             |
| Turn of the creature             | Of the next one in the order, in the next round if it was the last; then, no turn |
| Effect that follows the creature | Deleted: detached, the effect of a hidden creature would appear to the players    |
| `templateId` of a monster        | Unchanged: it only records where the monster comes from                           |

The storage keeps the references right and applies no rules: if passing the turn must do more, such as counting
durations, the command does it and sends the new session too.

**Revision.** Each campaign has a number that grows by one with every saved command. A client that receives
number 12 after 10 knows that it missed something and asks for the whole state. `saveChanges` also takes the
revision that the command started from, and refuses with `stale` if it is no longer the current one. So
changes computed from an old state cannot overwrite newer ones, even from another process.

**General tips** are in the state of every campaign of their owner. When they change, or their campaign is
created or deleted, the revision of the others grows too, and `otherCampaigns` tells which ones and their new
revision. The server must send them to the tables that are running.

### Ownership

Every function on a campaign takes `{ ownerId, campaignId }` and runs inside `inCampaign`, which looks for a
campaign with both. Otherwise the answer is `not_found`, the same as for a campaign that does not
exist. The administrator has no exception here. A command cannot change the owner of a campaign.

The link of the players' screen will have to give both ids, as it has no account.

### Images

Entities refer to images by id, and there is no table of images yet. All the references are in:

- `appearances[].imageId` of creatures and monster templates
- `image.fileId` and `effects[].source.fileId` of scenes
- `curtain.imageId` of the session

An image that is in none of them is unused. They can be collected with `json_each` in the transaction that
deletes the records of the images; the files go after it. An image just uploaded is not used yet, so a recent one
must be kept. A new field that refers to an image must be added to this list.

## Measures

`pnpm --filter @lucerna/server bench`: 20 scenes with 500 straight wall segments each and 300 creatures with a token each, on Node
22.24 and a Xeon at 2.1 GHz. The database is 1.2 MB.

| Operation                                         | Median | Slowest 5% |
| ------------------------------------------------- | ------ | ---------- |
| Load the running table                            | 10 ms  | 15 ms      |
| List the 20 scenes, complete                      | 23 ms  | 31 ms      |
| Move a token, with the wait for the disk (16 KiB) | 0.5 ms | 1 ms       |

The last one depends on the disk. A test checks that a move writes only a few pages.

## Consequences

- Changing one door writes its whole scene again, about 20 KB in these maps. Walls can get tables of their own if an editor
  needs it.
- The database cannot search inside entities quickly. A query that needs it gets a generated column with an
  index, in a migration.
- An older program that finds a field it does not know calls the entity unreadable. Going back to an older version needs the
  backup made before the update.

Callers must know that:

- **Saving creates what does not exist.** A command reads the entity first, and answers `not_found` if it is missing.
  Otherwise a command on a token just deleted would bring it back.
- **`updateUser` takes a function,** which receives the stored user inside the transaction. So two changes
  cannot overwrite each other. It cannot wait: a password hash is computed before.
- **Not every error is a `StorageError`.** A database locked for more than 5 seconds and a disk that fails or is full
  give the `SqliteError` of the library. Both must become an answer: an error that nobody catches stops the
  process.
- **A damaged scene** stops the deletion of creatures, because its effects could follow them. It can itself be deleted.
