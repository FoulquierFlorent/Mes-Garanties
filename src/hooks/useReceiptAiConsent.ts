import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useUserId } from "@/hooks/useUserId";
import { getReceiptAiConsent, setReceiptAiConsent } from "@/lib/receipt-ai-consent.functions";

export function useReceiptAiConsent(enabled = true) {
  const userId = useUserId();
  const client = useQueryClient();
  const read = useServerFn(getReceiptAiConsent);
  const write = useServerFn(setReceiptAiConsent);
  const queryKey = ["receipt-ai-consent", userId] as const;
  const query = useQuery({
    queryKey,
    queryFn: () => read(),
    enabled: !!userId && enabled,
    retry: false,
  });
  const mutation = useMutation({
    mutationFn: (granted: boolean) => write({ data: { granted } }),
    onMutate: async () => {
      await client.cancelQueries({ queryKey });
    },
    onSuccess: (granted) => {
      client.setQueryData(queryKey, granted);
    },
  });

  return {
    granted: !!userId && query.data === true && !mutation.isPending,
    ready: !!userId && query.isSuccess,
    saving: mutation.isPending,
    failed: query.isError || mutation.isError,
    change: mutation.mutate,
  };
}
