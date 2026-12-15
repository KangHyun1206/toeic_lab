import { Link } from "react-router";
import { EmptyState } from "@/components/states";
import { Button } from "@/components/ui/button";

export function NotFoundPage() {
  return (
    <EmptyState
      title="페이지를 찾을 수 없습니다"
      action={
        <Button asChild variant="outline">
          <Link to="/">대시보드로</Link>
        </Button>
      }
    />
  );
}
