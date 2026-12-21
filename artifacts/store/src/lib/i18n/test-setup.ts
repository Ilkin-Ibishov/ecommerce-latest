import messages from "./messages";
import { registerSyncDictionaries } from "./context";

registerSyncDictionaries(messages as unknown as Record<string, Record<string, unknown> & { Admin?: Record<string, unknown> }>);
