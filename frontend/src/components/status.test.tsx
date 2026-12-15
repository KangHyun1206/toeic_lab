import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LevelMeter, VerdictBadge } from "./status";

describe("status components", () => {
  it("verdict badge always carries a text label (not color only)", () => {
    render(<VerdictBadge verdict="partial" />);
    expect(screen.getByText("부분 정답")).toBeInTheDocument();
  });
  it("level meter shows the level name", () => {
    render(<LevelMeter level={1} />);
    expect(screen.getByText("취약")).toBeInTheDocument();
    expect(screen.getByTitle("숙련도 L1 취약")).toBeInTheDocument();
  });
});
