import { Keyboard } from "react-native";

/**
 * How tall the keyboard was the last time it came up, so a sheet can make room for it *before* it
 * arrives (the entry sheet's note: the keypad gives way to exactly the keyboard's height, and nothing
 * above it moves). Until the first time, a phone's usual English keyboard with its suggestion bar.
 */
let last = 336;
Keyboard.addListener("keyboardWillShow", (e) => { if (e.endCoordinates.height > 0) last = e.endCoordinates.height; });

export function keyboardHeight(): number {
  return Keyboard.metrics()?.height || last;
}
