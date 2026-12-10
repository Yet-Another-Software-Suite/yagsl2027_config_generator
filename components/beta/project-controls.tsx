"use client"

import type { ReactNode } from "react"
import { Gamepad2 } from "lucide-react"

/**
 * How the generated example project drives, read from its controller bindings: the Commands v2 example's
 * RobotContainer, and the Commands v3 example's teleop opmodes and their shared DriverButtons. Keep it in step with
 * the examples when their bindings change.
 */

function Key({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded border border-border bg-muted px-1.5 font-mono text-xs">
      {children}
    </kbd>
  )
}

function Row({ keys, children }: { keys: ReactNode[]; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3 py-1.5">
      <span className="flex w-28 shrink-0 flex-wrap items-center gap-1">
        {keys.map((k, i) => (
          <Key key={i}>{k}</Key>
        ))}
      </span>
      <span className="text-sm">{children}</span>
    </li>
  )
}

const FIELD_RELATIVE = (
  <>
    Drive. Forward is away from your driver station, whichever way the robot faces, on either alliance.
  </>
)

export function ProjectControls({ framework }: { framework: "commands2" | "commands3" }) {
  return (
    <div className="space-y-3 rounded-md border border-border p-4">
      <p className="flex items-center gap-2 text-sm font-semibold">
        <Gamepad2 className="icon-semibold h-4 w-4" /> Driving the robot
      </p>
      <p className="text-sm text-muted-foreground">
        The project reads an Xbox controller on Driver Station port 0. Sticks ignore the first 5% of travel.
      </p>
      {framework === "commands2" ? (
        <ul className="divide-y divide-border">
          <Row keys={["Left stick"]}>{FIELD_RELATIVE}</Row>
          <Row keys={["Right stick"]}>
            Turns the robot. At first, pushing it left or right sets how fast the robot spins, left counterclockwise.
          </Row>
          <Row keys={["A"]}>
            Switches how the right stick turns the robot, between two modes. Spin mode, the first, uses the stick&apos;s
            left and right to set how fast the robot spins. Heading mode, sometimes called clock drive, points the robot the way the stick points. The
            left stick drives the same way in both.
          </Row>
          <Row keys={["X"]}>Hold: drive to 3 m, 3 m facing 180° with PathPlanner.</Row>
          <Row keys={["Y"]}>Hold: drive to the same point with YAMS.</Row>
          <Row keys={["Menu", "View"]}>Together: the way the robot faces becomes forward.</Row>
        </ul>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">Pick a teleop opmode on the Driver Station:</p>
          <ul className="space-y-1.5 text-sm">
            <li>
              <span className="font-medium">Angular Velocity Control:</span> the right stick spins the robot. Half speed;
              hold <Key>RB</Key> for full speed.
            </li>
            <li>
              <span className="font-medium">Heading Control:</span> the right stick points the way the robot faces. Half
              speed; hold <Key>RB</Key> for full speed.
            </li>
            <li>
              <span className="font-medium">Demo Mode:</span> 30% speed, and the left stick moves the robot the way it
              faces, not by the field. For driving around people.
            </li>
          </ul>
          <ul className="divide-y divide-border">
            <Row keys={["Left stick"]}>{FIELD_RELATIVE} Demo Mode drives by the robot instead.</Row>
            <Row keys={["X"]}>Hold: lock the wheels in an X, so the robot is hard to push.</Row>
            <Row keys={["Y"]}>Hold: drive to 3 m, 3 m facing 180°.</Row>
            <Row keys={["Menu", "View"]}>Together: the way the robot faces becomes forward.</Row>
          </ul>
        </>
      )}
      <p className="text-xs text-muted-foreground">
        In Utility mode the sticks do nothing: it&apos;s for live tuning.
      </p>
    </div>
  )
}
