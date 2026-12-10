// src/hooks/useRooms.ts
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createRoom,
  joinRoom,
  getJoinedRooms,
  getRoomDetail,
  deleteRoom,
  extendRoom,
  lockRoom,
  ApiResponse,
  CreateRoomResponse,
  JoinRoomResponse,
  JoinedRoomsResponse,
  RoomDetailResponse,
  DeleteRoomResponse,
  ExtendRoomResponse,
  CreateRoomOptions,
  updateRoomSettings,
  setMemberRole,
  removeMember,
} from "@/api/rooms.api";

/* =========================
   Helpers
========================= */

function assertOk<T>(res: ApiResponse<T>): T {
  if (res.ok === false) {
    throw new Error(res.error.message);
  }
  return res.data;
}


/* =========================
   Queries
========================= */

/**
 * List rooms joined by current client
 */
export function useJoinedRooms(includeExpired = false) {
  return useQuery<JoinedRoomsResponse>({
    queryKey: ["rooms", "joined", includeExpired],
    queryFn: async () => {
      const res = await getJoinedRooms(includeExpired);
      return assertOk(res);
    },
  });
}

/**
 * Get single room detail (for timer: expires_at, expires_in)
 */
export function useRoomDetail(roomCode: string | undefined) {
  return useQuery<RoomDetailResponse>({
    queryKey: ["rooms", roomCode],
    queryFn: async () => {
      if (!roomCode) throw new Error("No room code");
      const res = await getRoomDetail(roomCode);
      return assertOk(res);
    },
    enabled: !!roomCode,
    // Retry only what might be a blip. "Not a member" / "not found" / "expired" are answers:
    // retrying them just kept a visitor from a scanned QR waiting ~1 s for the Join screen.
    retry: (count, err) => count < 1 && !/not a room member|not found|expired|removed/i.test(err.message),
    refetchInterval: 60_000, // safety net; realtime "room" signals refresh it immediately
  });
}

/* =========================
   Mutations
========================= */

/**
 * Create room (owner = current client). Pass optional custom name.
 */
export function useCreateRoom() {
  const queryClient = useQueryClient();

  return useMutation<CreateRoomResponse, Error, CreateRoomOptions | string | undefined>({
    mutationFn: async (opts) => {
      const res = await createRoom(opts ?? {});
      return assertOk(res);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["rooms", "joined"],
      });
    },
  });
}

/**
 * Join existing room
 */
export function useJoinRoom() {
  const queryClient = useQueryClient();

  return useMutation<JoinRoomResponse, Error, string | { code: string; pin?: string }>({
    mutationFn: async (arg) => {
      const { code, pin } = typeof arg === "string" ? { code: arg, pin: undefined } : arg;
      const res = await joinRoom(code, pin);
      return assertOk(res);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["rooms", "joined"],
      });
    },
  });
}

/**
 * Owner delete room
 */
export function useDeleteRoom() {
  const queryClient = useQueryClient();

  return useMutation<DeleteRoomResponse, Error, string>({
    mutationFn: async (code: string) => {
      const res = await deleteRoom(code);
      return assertOk(res);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["rooms", "joined"],
      });
    },
  });
}

/**
 * Owner extend room lifetime
 */
export function useExtendRoom() {
  const queryClient = useQueryClient();

  return useMutation<
    ExtendRoomResponse,
    Error,
    { code: string; minutes: number }
  >({
    mutationFn: async ({ code, minutes }) => {
      const res = await extendRoom(code, minutes);
      return assertOk(res);
    },
    onSuccess: (_, { code }) => {
      queryClient.invalidateQueries({
        queryKey: ["rooms", "joined"],
      });
      queryClient.invalidateQueries({
        queryKey: ["rooms", code],
      });
    },
  });
}

/**
 * Owner lock/unlock: a locked room accepts no new members
 */
export function useLockRoom(code: string) {
  const queryClient = useQueryClient();
  return useMutation<{ code: string; locked: boolean }, Error, boolean>({
    mutationFn: async (locked) => assertOk(await lockRoom(code, locked)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["rooms", code] }),
  });
}

/** Owner: PIN on/off, owner-only uploads */
export function useRoomSettings(code: string) {
  const queryClient = useQueryClient();
  return useMutation<{ status: string }, Error, { pin?: string | null; owner_uploads_only?: boolean }>({
    mutationFn: async (settings) => assertOk(await updateRoomSettings(code, settings)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["rooms", code] }),
  });
}

/** Owner: co-owner on/off. Owner / co-owner: remove someone (they can't rejoin). */
export function useMemberActions(code: string) {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["rooms", code] });
  const setRole = useMutation<unknown, Error, { id: number; role: "admin" | "member" }>({
    mutationFn: async ({ id, role }) => assertOk(await setMemberRole(code, id, role)),
    onSuccess: refresh,
  });
  const remove = useMutation<unknown, Error, number>({
    mutationFn: async (id) => assertOk(await removeMember(code, id)),
    onSuccess: refresh,
  });
  return { setRole, remove };
}
