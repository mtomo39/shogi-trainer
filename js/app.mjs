import { createBoard } from "./board.mjs";
import { ensureIsolated } from "./isolate.mjs";
import { positionFrom } from "./rules.mjs";

const app = document.querySelector("#app");
if (ensureIsolated(() => {})) {
  createBoard(app, () => {}).show({ pos: positionFrom([]), canMove: true, assist: { attacks: false, threatened: false } });
  app.dataset.screen = "game";
}
