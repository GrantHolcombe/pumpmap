// The body map's artwork (components/BodyMap.vue draws it). Original for this app: a smooth,
// symmetric silhouette (half drawn as curves, mirrored around x = 100) with simple mitten hands.
// Muscle regions are rough shapes for the right half, clipped to the silhouette so they follow
// its edges; the left half is the same mirrored. Later regions in a list paint over earlier ones.
//
// Two figures, picked in Settings > Body map figure (app_user.body_shape): broader shoulders (the
// default) or wider hips. A display preference only, so the code and the UI describe the drawing,
// never a gender. The wider-hips figure has narrower shoulders and arms set closer in, a narrower
// waist and wider hips, so the regions on those parts have their own shapes.
import type { Region } from "./muscles";
import type { BodyShape } from "./session";

export interface RegionShape {
  region: Region;
  d: string;
}

export interface Figure {
  outline: string;
  front: RegionShape[];
  back: RegionShape[];
  /** A few anatomy lines: the midline, ab rows, shoulder blades. */
  frontLines: string;
  backLines: string;
}

const ABS = "M101 116 C110 118 120 118 127 116 C130 140 130 160 127 186 C118 196 108 198 101 198 Z";
const LOWER_LEG = "M100 314 H140 V408 H100 Z";
const HAMSTRING = (top: number) => `M100 ${top} H140 V306 H100 Z`;

export const FIGURES: Record<BodyShape, Figure> = {
  shoulders: {
    outline:
      "M100 8 C112 8 119 18 118 32 C118 43 114 50 110 55 C109 58 109 62 110 65 C116 71 127 72 137 76 C147 80 151 91 151 104 C152 122 153 140 154 158 C156 176 158 194 159 207 C163 214 165 228 161 238 C157 246 148 245 146 237 C144 228 146 216 147 208 C145 190 142 174 140 158 C138 140 137 124 134 112 C132 132 128 150 127 168 C127 186 132 200 133 216 C134 250 130 280 127 302 C125 316 130 332 129 352 C128 374 122 392 120 405 C123 415 126 424 120 429 C114 432 106 431 104 425 C103 417 106 409 106 400 C106 384 108 368 108 350 C108 332 106 318 106 305 C106 280 104 250 100 226 C96 250 94 280 94 305 C94 318 92 332 92 350 C92 368 94 384 94 400 C94 409 97 417 96 425 C94 431 86 432 80 429 C74 424 77 415 80 405 C78 392 72 374 71 352 C70 332 75 316 73 302 C70 280 66 250 67 216 C68 200 73 186 73 168 C72 150 68 132 66 112 C63 124 62 140 60 158 C58 174 55 190 53 208 C54 216 56 228 54 237 C52 245 43 246 39 238 C35 228 37 214 41 207 C42 194 44 176 46 158 C47 140 48 122 49 104 C49 91 53 80 63 76 C73 72 84 71 90 65 C91 62 91 58 90 55 C86 50 82 43 82 32 C81 18 88 8 100 8 Z",
    front: [
      { region: "traps", d: "M100 58 C108 64 118 70 132 74 L130 82 C118 80 108 78 100 78 Z" },
      { region: "shoulders", d: "M128 74 C142 74 156 86 156 104 C156 112 150 116 142 114 C136 110 130 100 126 88 Z" },
      { region: "chest", d: "M101 80 C112 78 126 80 134 90 C136 100 133 110 126 114 C116 118 106 117 101 114 Z" },
      { region: "biceps", d: "M133 106 H160 V160 H133 Z" },
      { region: "forearms", d: "M136 160 H166 V212 H136 Z" },
      // Obliques, under the abs' edge.
      { region: "abdominals", d: "M120 114 L135 110 C131 130 127 150 127 168 C127 186 132 198 133 206 L118 198 Z" },
      { region: "abdominals", d: ABS },
      { region: "quadriceps", d: "M100 224 C110 216 124 208 136 204 L140 306 H100 Z" },
      { region: "calves", d: LOWER_LEG },
    ],
    back: [
      { region: "lats", d: "M100 116 C108 104 122 94 136 92 C138 110 136 130 130 150 C126 162 118 172 108 178 L100 178 Z" },
      { region: "middle back", d: "M100 98 C108 92 118 88 128 90 C128 108 122 126 112 140 L100 146 Z" },
      { region: "lower back", d: "M100 146 C108 146 118 148 126 150 C128 164 128 176 126 184 C116 180 108 178 100 180 Z" },
      { region: "traps", d: "M100 56 C108 64 120 70 140 78 C130 84 118 90 110 100 C105 110 102 122 100 132 Z" },
      { region: "shoulders", d: "M128 74 C142 74 156 86 156 104 C156 112 150 116 142 114 C136 110 130 100 126 88 Z" },
      { region: "triceps", d: "M133 106 H160 V160 H133 Z" },
      { region: "forearms", d: "M136 160 H166 V212 H136 Z" },
      { region: "glutes", d: "M100 178 C114 176 130 186 134 204 C134 216 126 224 114 224 C106 224 100 220 100 214 Z" },
      { region: "hamstrings", d: HAMSTRING(224) },
      { region: "calves", d: LOWER_LEG },
    ],
    frontLines: "M100 84 V196 M84 138 H116 M85 160 H115",
    backLines: "M100 66 V176 M82 100 C88 112 94 116 100 112 C106 116 112 112 118 100",
  },
  hips: {
    outline:
      "M100 10 C111 10 117 19 116 32 C116 42 113 49 109 54 C108 58 108 62 109 66 C114 71 122 73 130 77 C139 81 145 91 145 103 C146 121 148 139 150 157 C153 175 156 193 157 206 C161 213 163 226 159 236 C155 244 146 243 144 235 C142 226 144 214 145 207 C143 190 139 174 136 157 C133 140 131 124 128 112 C129 128 125 144 121 158 C119 174 133 196 135 218 C137 250 131 280 126 302 C124 316 128 332 127 352 C126 374 120 392 119 405 C122 415 124 424 118 429 C112 432 105 431 103 425 C102 417 105 409 105 400 C105 384 107 368 107 350 C107 332 105 318 105 305 C105 280 104 250 100 228 C96 250 95 280 95 305 C95 318 93 332 93 350 C93 368 95 384 95 400 C95 409 98 417 97 425 C95 431 88 432 82 429 C76 424 78 415 81 405 C80 392 74 374 73 352 C72 332 76 316 74 302 C69 280 63 250 65 218 C67 196 81 174 79 158 C75 144 71 128 72 112 C69 124 67 140 64 157 C61 174 57 190 55 207 C56 214 58 226 56 235 C54 243 45 244 41 236 C37 226 39 213 43 206 C44 193 47 175 50 157 C52 139 54 121 55 103 C55 91 61 81 70 77 C78 73 86 71 91 66 C92 62 92 58 91 54 C87 49 84 42 84 32 C83 19 89 10 100 10 Z",
    front: [
      { region: "traps", d: "M100 60 C108 66 116 71 126 75 L124 82 C114 81 106 80 100 80 Z" },
      { region: "shoulders", d: "M121 75 C134 75 149 86 149 103 C149 111 144 114 137 112 C131 108 126 99 120 88 Z" },
      { region: "chest", d: "M101 84 C110 82 122 84 128 92 C131 102 128 112 121 116 C113 119 105 117 101 113 Z" },
      { region: "biceps", d: "M130 106 H156 V158 H130 Z" },
      { region: "forearms", d: "M133 156 H162 V212 H142 Z" },
      { region: "abdominals", d: "M118 114 L130 110 C129 128 125 144 121 158 C119 174 128 190 133 206 L118 198 Z" },
      { region: "abdominals", d: ABS },
      { region: "quadriceps", d: "M100 226 C110 218 124 210 138 206 L140 306 H100 Z" },
      { region: "calves", d: LOWER_LEG },
    ],
    back: [
      { region: "lats", d: "M100 116 C108 104 118 96 129 92 C131 106 128 124 124 140 C121 154 116 166 108 174 L100 175 Z" },
      { region: "middle back", d: "M100 98 C106 92 114 88 122 90 C122 106 117 124 108 138 L100 144 Z" },
      { region: "lower back", d: "M100 144 C108 144 116 146 122 150 C121 162 121 170 122 180 C114 176 106 175 100 176 Z" },
      { region: "traps", d: "M100 58 C108 65 118 71 133 78 C124 84 114 90 107 100 C103 110 101 120 100 128 Z" },
      { region: "shoulders", d: "M121 75 C134 75 149 86 149 103 C149 111 144 114 137 112 C131 108 126 99 120 88 Z" },
      { region: "triceps", d: "M130 106 H156 V158 H130 Z" },
      { region: "forearms", d: "M133 156 H162 V212 H142 Z" },
      { region: "glutes", d: "M100 176 C116 174 134 186 138 206 C138 220 128 228 114 228 C106 228 100 224 100 218 Z" },
      { region: "hamstrings", d: HAMSTRING(228) },
      { region: "calves", d: LOWER_LEG },
    ],
    frontLines: "M100 84 V196 M87 140 H113 M89 160 H111",
    backLines: "M100 66 V174 M85 98 C90 110 95 114 100 110 C105 114 110 110 115 98",
  },
};
