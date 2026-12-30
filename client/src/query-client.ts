// Client React Query local (remplace spaceQueryClient du SDK Muse).
// Mêmes réglages conservateurs : pas de refetch au retour de focus,
// staleTime 30 s, une seule tentative en cas d'échec.

import { QueryClient } from "@tanstack/react-query";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});
