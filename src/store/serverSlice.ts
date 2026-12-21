import { ServerSlice, AppSliceCreator } from "./types";

export const createServerSlice: AppSliceCreator<ServerSlice> = (set) => ({
    serverStatus: "connecting",
    isSynced: false,
    reconnectRequest: 0,
    setServerStatus: (status) => set({ serverStatus: status }),
    setIsSynced: (isSynced) => set({ isSynced: isSynced }),
    requestReconnect: () => set((state) => ({ reconnectRequest: state.reconnectRequest + 1 })),
});
