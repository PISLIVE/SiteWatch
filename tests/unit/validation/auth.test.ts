import { describe, expect, it } from "vitest";

import {
  forgotPasswordSchema,
  resetPasswordSchema,
  signInSchema,
  signUpSchema,
} from "@/lib/validation/auth";

describe("signInSchema", () => {
  it("accepts a normal email and password", () => {
    const result = signInSchema.safeParse({
      email: "User@Example.com",
      password: "hunter2hunter2",
    });

    expect(result.success).toBe(true);
    expect(result.success && result.data.email).toBe("user@example.com");
  });

  it("rejects an invalid email", () => {
    const result = signInSchema.safeParse({
      email: "not-an-email",
      password: "hunter2hunter2",
    });

    expect(result.success).toBe(false);
  });

  it("rejects an empty password", () => {
    const result = signInSchema.safeParse({ email: "user@example.com", password: "" });

    expect(result.success).toBe(false);
  });
});

describe("signUpSchema", () => {
  it("requires a name of at least two characters", () => {
    expect(signUpSchema.safeParse({ name: "A", email: "a@b.co", password: "longenough1" }).success).toBe(
      false,
    );
  });

  it("requires a password of at least ten characters", () => {
    const result = signUpSchema.safeParse({
      name: "Ada Lovelace",
      email: "ada@example.com",
      password: "short",
    });

    expect(result.success).toBe(false);
    expect(result.success === false && result.error.issues[0]?.message).toContain(
      "10 characters",
    );
  });

  it("accepts a valid payload", () => {
    const result = signUpSchema.safeParse({
      name: "Ada Lovelace",
      email: "ada@example.com",
      password: "correct-horse-battery",
    });

    expect(result.success).toBe(true);
  });
});

describe("forgotPasswordSchema", () => {
  it("rejects an invalid email", () => {
    expect(forgotPasswordSchema.safeParse({ email: "nope" }).success).toBe(false);
  });
});

describe("resetPasswordSchema", () => {
  it("rejects a short password", () => {
    expect(resetPasswordSchema.safeParse({ password: "short" }).success).toBe(false);
  });

  it("accepts a long enough password", () => {
    expect(
      resetPasswordSchema.safeParse({ password: "correct-horse-battery" }).success,
    ).toBe(true);
  });
});
