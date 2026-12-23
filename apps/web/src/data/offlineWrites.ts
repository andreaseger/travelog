// Every module that defines offline writes (`defineOfflineMutation`). main.tsx imports this
// before the offline cache is restored, so a write queued before a reload finds how to send itself.
import "./board.ts";
import "./day.ts";
