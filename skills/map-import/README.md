# Map import skill

The skill that turns a map image into a scene file in a Claude chat arrives in phase 5. It is not
written yet. See "Detection skill" in [the specification](../../docs/SPEC.md).

The file format already exists: there is a
[JSON Schema](../../packages/schema/json/vtt-scene.v1.schema.json), and
[note 0002](../../docs/decisions/0002-scene-file-validation.md) lists the rules that only
`parseVttScene` checks.
