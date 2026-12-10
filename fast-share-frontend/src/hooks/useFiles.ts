// src/hooks/useFiles.ts

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  getRoomFiles,
  uploadFile,
  deleteFile,
  fileDownloadUrl,
  fetchDecryptedFile,
  FileItem,
  GetRoomFilesResponse,
  UploadFileResponse,
  DeleteFileResponse,
} from "@/api/files.api";
import { ApiResponse } from "@/api/rooms.api";
import { roomKey } from "@/lib/e2ee";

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
 * List all files for a room
 */
export function useRoomFiles(roomCode: string, { live }: { live: boolean }) {
  return useQuery<GetRoomFilesResponse>({
    queryKey: ["rooms", roomCode, "files"],
    queryFn: async () => {
      const res = await getRoomFiles(roomCode);
      return assertOk(res);
    },
    enabled: !!roomCode,
    // Realtime signals refresh this; poll slowly only while disconnected
    refetchInterval: live ? false : 10_000,
    refetchOnWindowFocus: true,
    placeholderData: keepPreviousData,
  });
}

/* =========================
   Mutations
========================= */

/**
 * Upload a file to a room
 */
export function useUploadFile(roomCode: string) {
  const queryClient = useQueryClient();

  return useMutation<UploadFileResponse, Error, { file: File; once?: boolean; onProgress?: (fraction: number) => void }>({
    mutationFn: async ({ file, once, onProgress }) => {
      const res = await uploadFile(roomCode, file, once, onProgress);
      return assertOk(res);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["rooms", roomCode, "files"],
      });
    },
  });
}

/**
 * Delete a file (owner / admin only)
 */
export function useDeleteFile(roomCode: string) {
  const queryClient = useQueryClient();

  return useMutation<DeleteFileResponse, Error, number>({
    mutationFn: async (fileId: number) => {
      const res = await deleteFile(fileId);
      return assertOk(res);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["rooms", roomCode, "files"],
      });
    },
  });
}

/**
 * Download a file. A plain navigation (not fetch): the API redirects to a signed storage URL
 * with "Content-Disposition: attachment", so the browser saves it and stays on the page.
 * No CORS needed and the file never sits in JS memory.
 */
export function useDownloadFile(roomCode: string) {
  return async (fileId: number, filename: string) => {
    if (!(await roomKey(roomCode))) return void window.location.assign(fileDownloadUrl(fileId));
    // Encrypted room: decrypt in the browser, then save
    const blob = await fetchDecryptedFile(roomCode, fileId);
    const url = URL.createObjectURL(blob);
    Object.assign(document.createElement("a"), { href: url, download: filename }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
}
