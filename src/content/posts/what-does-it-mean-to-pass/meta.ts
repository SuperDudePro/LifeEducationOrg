import type { LifeEducationPostMeta } from "../../postTypes";
import cardImage from "./images/card-image.webp";
import heroImage from "./images/hero-image.webp";

export const metadata = {
  slug: "what-does-it-mean-to-pass",
  title: "What Does It Mean to Pass?",
  excerpt: "What does a passing grade actually certify? Explore a real high school grading system, experiment with its 50% floor, and decide what you think passing should mean.",
  publishedAt: "2026-12-20",
  displayDate: "December 20, 2026",
  status: "Recent",
  topic: "Schooling",
  tags: ["LifeEducation", "Schooling", "Grading", "Equity", "AQR", "Quantitative Reasoning"],
  cardImage,
  cardAlt: "A nearly blank assessment sheet with a large circled emerald D and a graphite pencil.",
  heroImage,
  heroAlt: "Two assessments, one filled with calculations and the other nearly blank, both marked with a circled emerald D.",
} satisfies LifeEducationPostMeta;
