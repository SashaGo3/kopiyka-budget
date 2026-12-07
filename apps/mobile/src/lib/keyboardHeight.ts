import { Keyboard } from "react-native";

let last = 336;
Keyboard.addListener("keyboardWillShow", (e) => { if (e.endCoordinates.height > 0) last = e.endCoordinates.height; });

export function keyboardHeight(): number {
  return Keyboard.metrics()?.height || last;
}
