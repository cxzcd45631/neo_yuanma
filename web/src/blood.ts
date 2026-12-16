import { field } from './content.json'
export function bloodState(level = 1) {
  return field.wound.blood.find((s) => level >= s.at)!
}
