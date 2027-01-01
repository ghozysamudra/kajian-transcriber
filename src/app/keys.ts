// How the keys are called that do something, as they are written on this computer's keyboard.

const isApple = /Mac|iPhone|iPad/.test(navigator.userAgent);
const CONTROL = isApple ? "⌘" : "Ctrl";
const SHIFT = isApple ? "⇧" : "Shift";

export const UNDO_KEYS = [CONTROL, "Z"];
export const REDO_KEYS = [CONTROL, SHIFT, "Z"];
export const COPY_KEYS = [CONTROL, "D"];
