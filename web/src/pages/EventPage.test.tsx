import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { SignUpResultMessage } from "./EventPageParts";

test("a waitlisted sign-up result shows its position", () => {
  const html = renderToStaticMarkup(
    <SignUpResultMessage result={{ attendeeId: "a1", status: "waitlisted", position: 2 }} />,
  );
  expect(html).toContain("position 2");
});
