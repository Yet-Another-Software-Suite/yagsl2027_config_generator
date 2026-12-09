"use client"

// The terms every person accepts before using Guided Setup, a beta. Modeled on the YASS website's Quiz Disclaimer.

import { useId, useState, type ReactNode } from "react"
import { ArrowRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { cn } from "@/lib/utils"

/** Raise this when the terms change, so everyone accepts the current ones. */
export const DISCLAIMER_VERSION = "1.0"
const EFFECTIVE = "December 9, 2026"
const EMAIL = "rivet@yassrobotics.com"

function Section({ number, title, children }: { number: number; title: string; children: ReactNode }) {
  return (
    <div>
      <h2 className="mb-2 text-base font-bold text-foreground">
        {number}. {title}
      </h2>
      <div className="space-y-2">{children}</div>
    </div>
  )
}

export function BetaDisclaimer({ onAccept }: { onAccept: () => void }) {
  const [agreed, setAgreed] = useState(false)
  const checkboxId = useId()
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-2">
        <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">Guided Setup beta</p>
        <h2 className="text-2xl font-bold sm:text-3xl">Beta Disclaimer</h2>
        <p className="font-mono text-sm text-muted-foreground">
          Version {DISCLAIMER_VERSION} &middot; Effective {EFFECTIVE}
        </p>
        <p className="text-muted-foreground">
          Before you try Guided Setup, read and accept the terms below. If you are under 18, we encourage you to read
          them with a parent, guardian or team mentor.
        </p>
      </div>

      <div className="space-y-6 rounded-sm border border-border bg-card p-5 text-sm leading-relaxed text-muted-foreground sm:p-6 sm:text-base">
        <Section number={1} title="About Guided Setup">
          <p>
            Guided Setup walks you through your swerve drive's config one question at a time, builds a robot project
            from the latest YAGSL example, and then checks and tunes your robot with you, live from this page. It was
            made for the students of our own teams. YASS shares it publicly in the hope that it may also help others in
            the robotics community.
          </p>
        </Section>

        <Section number={2} title="This is a beta">
          <p>
            Guided Setup is an experiment. It may have bugs, it may change or be removed without notice, and its checks
            may pass or fail when they shouldn't. The config generator and the Quick Start Guide are still the
            supported way to set up YAGSL. If something here doesn't look right, trust what you see on the robot, and
            fall back to the Quick Start Guide.
          </p>
        </Section>

        <Section number={3} title="Your robot will move">
          <p>
            The tuning steps send commands straight to your motors, and the modules turn and spin as soon as a tuning
            mode is on. You are responsible for your robot and the people around it. Keep the robot up on blocks with
            every wheel clear, keep hands and loose clothing away from the modules, and always have someone at the
            Driver Station, ready to disable the robot.
          </p>
        </Section>

        <Section number={4} title="Status of Guided Setup">
          <p>
            Guided Setup is not official material of, and is not affiliated with or endorsed by, FIRST, WPILib or any
            vendor whose hardware or software it mentions. It does not replace the vendors' documentation, your team's
            safety training or the supervision of qualified adults.
          </p>
        </Section>

        <Section number={5} title="Your data">
          <p>
            Guided Setup runs entirely in your web browser. It builds your robot project on your computer and talks
            straight to your robot over your own network. YASS does not collect, record or receive your config, your
            robot's readings, your gains or your progress, and has no means of knowing any of them. To build your
            project, your browser downloads the latest YAGSL example project from config.yagsl.com, which, like any
            download, may log the request. Your browser keeps your progress and a note that you accepted this
            disclaimer, so you can pick up where you left off. You can remove both at any time by clearing this site's
            data in your browser.
          </p>
        </Section>

        <Section number={6} title="Use of artificial intelligence">
          <p>
            Guided Setup, including its code, its checks and its instructions, was prepared with the assistance of
            artificial intelligence tools. Experienced mentors, most with more than ten years in FIRST robotics, review
            YASS tools before they leave beta. Guided Setup is still being tested, so expect rough edges. We understand
            that some people prefer not to use material prepared this way. If that is your preference, we respect it,
            and we invite you to use the config generator and the Quick Start Guide, or material that you or your team
            have written yourselves.
          </p>
        </Section>

        <Section number={7} title="No warranty">
          <p>
            Guided Setup is shared as a courtesy and is provided "as is" and "as available", without warranty of any
            kind, express or implied, including any warranty of accuracy, completeness or fitness for a particular
            purpose.
          </p>
          <p>
            To the fullest extent permitted by law, YASS and its contributors are not liable for any loss, damage or
            injury arising from the use of Guided Setup, including the robot project and the config it builds. Always
            follow your team's and venue's safety rules and the instructions of your mentors.
          </p>
        </Section>

        <Section number={8} title="Questions and concerns">
          <p>
            Please send any questions or concerns about Guided Setup to{" "}
            <a href={`mailto:${EMAIL}`} className="text-foreground underline underline-offset-2 hover:text-primary">
              {EMAIL}
            </a>
            .
          </p>
        </Section>
      </div>

      <form
        className="flex flex-col gap-3 sm:flex-row sm:items-stretch"
        onSubmit={(event) => {
          event.preventDefault()
          if (agreed) onAccept()
        }}
      >
        <label
          htmlFor={checkboxId}
          className={cn(
            "flex flex-1 cursor-pointer items-start gap-3 rounded-md border-2 p-4 transition-colors",
            agreed ? "border-primary bg-primary/10" : "border-border bg-card hover:border-primary/50",
          )}
        >
          <Checkbox id={checkboxId} checked={agreed} onCheckedChange={(value) => setAgreed(value === true)} className="mt-0.5 h-5 w-5" />
          <span className="space-y-1">
            <span className="block text-sm font-semibold">I agree to the terms</span>
            <span className="block text-sm text-muted-foreground">
              I have read this disclaimer in full, I understand it, and I agree to its terms.
            </span>
          </span>
        </label>
        <Button type="submit" size="lg" disabled={!agreed} className="h-auto min-h-12 px-6 sm:self-stretch">
          Accept and continue
          <ArrowRight className="h-4 w-4" />
        </Button>
      </form>
    </div>
  )
}
