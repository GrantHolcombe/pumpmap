# Demo mannequin

`mannequin.glb` is the exercise demo figure (`src/lib/mannequin.ts`): a rigged, low-poly human
base mesh (1,226 vertices, Rigify bone names, no textures).

- Source: "Male Base Mesh" by orange-juice-games (https://orange-juice-games.itch.io/male-base-mesh),
  re-uploaded with its license at https://github.com/BoQsc/Godot-Male-Base-Mesh
  (`Original/male_base_mesh.glb`, downloaded 2026-12-17, unchanged; renamed here).
- License: CC0 1.0 Universal (public domain dedication,
  https://creativecommons.org/publicdomain/zero/1.0/). No attribution is required; this note
  records where it came from.

The model faces +X with its left side toward -Z; `mannequin.ts` reads that from its bones, so a
replacement model only needs the same bone names.

The model is smooth: the muscles on it are our own art, drawn by `src/lib/muscle-detail.ts` in
centimetres on this model's rest pose and lit in the shader. They fit these proportions, so a
replacement model needs its outlines checked, with `npm run poses:sheet -- muscles`.

The second build (Settings > Body map figure > Wider hips) is the same model with its skin reshaped
when it loads (`src/lib/body-build.ts`), measured on this model too.
