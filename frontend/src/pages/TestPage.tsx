import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { EmptyState, ErrorState, Loading } from "@/components/states";
import { Button } from "@/components/ui/button";
import { TestResult } from "@/features/test/TestResult";
import { TestRunner } from "@/features/test/TestRunner";
import { api } from "@/services/api";
import type { TestSession } from "@/types";

export function TestPage() {
  const id = Number(useParams().id);
  const q = useQuery({
    queryKey: ["test", id],
    queryFn: () => api.get<TestSession>(`/api/tests/${id}`),
    enabled: Number.isFinite(id),
    staleTime: Infinity, // the runner owns the answers while in progress
  });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const t = q.data!;
  if (t.status === "abandoned")
    return (
      <EmptyState
        title="포기한 테스트입니다"
        description="이 테스트는 채점되지 않았습니다."
        action={
          <Button asChild>
            <Link to="/tests">새 테스트</Link>
          </Button>
        }
      />
    );
  return t.status === "submitted" ? <TestResult test={t} /> : <TestRunner key={t.id} test={t} />;
}
