// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { SingleFilePreview } from "./index";

vi.mock("@/app/components/Preview/SuggestedLinks", () => ({
  SuggestedLinks: () => <div data-testid="mock-suggested">Suggested</div>,
}));

describe("SingleFilePreview", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("<p>Single note body</p>", { status: 200 })
    );
  });

  afterEach(() => {
    cleanup();
  });

  it("renders Note, Image, Recording, Document, and fallback states", async () => {
    const { rerender, container } = render(
      <SingleFilePreview fileId="n1" fileType="txt" fileName="Note.txt" />
    );
    expect(await screen.findByText("Single note body")).toBeTruthy();
    expect(screen.getByTestId("mock-suggested")).toBeTruthy();

    rerender(<SingleFilePreview fileId="i1" fileType="png" fileName="Photo.png" />);
    expect(container.querySelector("img")).toBeTruthy();

    rerender(<SingleFilePreview fileId="r1" fileType="webm" fileName="Clip.webm" />);
    expect(container.querySelector("video")).toBeTruthy();

    rerender(<SingleFilePreview fileId="d1" fileType="pdf" fileName="Report.pdf" />);
    expect(screen.getByTitle("Report.pdf")).toBeTruthy();

    rerender(<SingleFilePreview fileId="" fileType="png" fileName="Missing.png" />);
    expect(screen.getByText("File not found.")).toBeTruthy();
  });
});