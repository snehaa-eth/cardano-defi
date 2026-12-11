"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { FloatingGetStartedButton } from "@/components/landing/FloatingGetStartedButton";
import { LandingFooter } from "@/components/landing/LandingFooter";
import { LandingHeader } from "@/components/landing/LandingHeader";
import { LandingHero } from "@/components/landing/LandingHero";
import { LiquidWaves } from "@/components/landing/LiquidWaves";
import { ResolutionPillarsSection } from "@/components/landing/ResolutionPillarsSection";
import { ScrollableSplitShowcase } from "@/components/landing/ScrollableSplitShowcase";
import { SecurityRailSection } from "@/components/landing/SecurityRailSection";
import type { LandingRole } from "@/components/landing/types";
import { UseCasesWheelSection } from "@/components/landing/UseCasesWheelSection";
import { WhyHyperfluidGridSection } from "@/components/landing/WhyHyperfluidGridSection";

/** Where each "get started" leads: payroll to the batch screen, a recipient to their streams, anything else to Create. */
const DESTINATION: Record<LandingRole, string> = { sender: "/create", payroll: "/payroll", recipient: "/streams" };

/** The landing page, at /. Layout and motion are Accord's (MIT, see app/(landing)/NOTICE.md); the copy is Hyperfluid's. */
export default function LandingPage() {
  const router = useRouter();
  const handleGetStarted = useCallback((role: LandingRole = "sender") => router.push(DESTINATION[role]), [router]);

  return (
    <div className="accord-landing">
      <LandingHeader onGetStarted={() => router.push("/dashboard")} />
      <FloatingGetStartedButton onGetStarted={() => router.push("/dashboard")} />

      <main className="accord-main">
        <LandingHero />
        <ScrollableSplitShowcase onGetStarted={(role) => handleGetStarted(role)} />
        <UseCasesWheelSection onGetStarted={(role) => handleGetStarted(role)} />
        <ResolutionPillarsSection />
        <WhyHyperfluidGridSection />
        <SecurityRailSection />
      </main>

      <LiquidWaves variant="band" />

      <LandingFooter onGetStarted={(role) => handleGetStarted(role)} />
    </div>
  );
}
