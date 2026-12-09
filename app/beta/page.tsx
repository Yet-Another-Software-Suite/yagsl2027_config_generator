import type { Metadata } from "next"
import { GuidedSetup } from "@/components/beta/guided-setup"

export const metadata: Metadata = {
  title: "Guided Setup (Beta) - Swerve Drive Config Generator",
  description: "Configure, deploy, check and tune a YAGSL swerve drive, one step at a time.",
}

export default function BetaPage() {
  return <GuidedSetup />
}
