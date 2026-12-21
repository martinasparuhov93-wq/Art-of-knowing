import { describe, expect, it } from "vitest";

import { formatCode, normalizeCode, roleOf, turnView, type Phase, type Role } from "@/lib/game";

const view = (phase: Phase, role: Role, isHost = false) =>
  turnView({ phase, role, isHost, activeName: "Ana", answererName: "Boris" });

describe("turn sequence", () => {
  it("lets only the active player draw a card", () => {
    expect(view("draw", "active").action?.rpc).toBe("draw_card");
    expect(view("draw", "other").action).toBeNull();
  });

  it("lets only the active player choose who answers, and only they see the card meanwhile", () => {
    expect(view("select", "active").choosesAnswerer).toBe(true);
    expect(view("select", "active").cardFaceUp).toBe(true);
    expect(view("select", "other").choosesAnswerer).toBe(false);
    expect(view("select", "other").cardFaceUp).toBe(false);
  });

  it("does not let the selected participant answer before the prediction is completed", () => {
    expect(view("predict", "answerer").action).toBeNull();
    expect(view("predict", "other").action).toBeNull();
    expect(view("predict", "active").action?.rpc).toBe("complete_prediction");
  });

  it("opens the answer step to the selected participant once the prediction is made", () => {
    expect(view("answer", "answerer").action?.rpc).toBe("complete_answer");
    expect(view("answer", "active").action).toBeNull();
  });

  it("lets the active player pass the turn when the conversation ends", () => {
    expect(view("conversation", "active").action?.rpc).toBe("next_turn");
    expect(view("conversation", "answerer").action).toBeNull();
  });

  it("never offers a skip in any step", () => {
    const phases: Phase[] = ["draw", "select", "predict", "answer", "conversation"];
    const roles: Role[] = ["active", "answerer", "other"];
    for (const phase of phases)
      for (const role of roles)
        expect(view(phase, role).action?.label.toLowerCase() ?? "").not.toContain("skip");
  });
});

describe("roles and room codes", () => {
  it("tells who asks and who answers", () => {
    const room = { current_player_id: "a", answerer_player_id: "b" };
    expect(roleOf(room, "a")).toBe("active");
    expect(roleOf(room, "b")).toBe("answerer");
    expect(roleOf(room, "c")).toBe("other");
  });

  it("accepts codes typed with dashes, spaces and lower case", () => {
    expect(normalizeCode(" abcd-2345 ")).toBe("ABCD2345");
    expect(formatCode("abcd2345")).toBe("ABCD-2345");
  });
});
