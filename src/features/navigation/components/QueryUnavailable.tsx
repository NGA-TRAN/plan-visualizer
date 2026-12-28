import { Button, Card } from "@/shared/components";

// This fallback must be available even when the optional panel never loads.
export function QueryUnavailable({
  retry,
  detail,
}: {
  retry: () => void;
  detail?: string;
}) {
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  return (
    <Card className="max-w-lg space-y-3 p-4 text-gray-900 dark:text-gray-100">
      <div role="alert" className="space-y-1">
        <strong>Query Engine is unavailable.</strong>
        <p className="text-sm">
          {detail ??
            (local
              ? "Check your connection and make sure the local preview server is running."
              : "Query Engine needs an internet connection to load. Check your connection and try again.")}
        </p>
      </div>
      <Button size="sm" onClick={retry}>
        Retry
      </Button>
    </Card>
  );
}
