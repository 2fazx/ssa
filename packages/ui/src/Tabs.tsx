"use client";

import * as RadixTabs from "@radix-ui/react-tabs";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { cn } from "./cn";

export function Tabs({ className, children, ...rest }: ComponentPropsWithoutRef<typeof RadixTabs.Root>) {
  return (
    <RadixTabs.Root className={cn("ssa-tabs", className)} {...rest}>
      {children}
    </RadixTabs.Root>
  );
}

export function TabsList({ className, children, ...rest }: ComponentPropsWithoutRef<typeof RadixTabs.List>) {
  return (
    <RadixTabs.List className={cn("ssa-tabs__list", className)} {...rest}>
      {children}
    </RadixTabs.List>
  );
}

export function TabsTrigger({ className, children, ...rest }: ComponentPropsWithoutRef<typeof RadixTabs.Trigger>) {
  return (
    <RadixTabs.Trigger className={cn("ssa-tabs__trigger", className)} {...rest}>
      {children}
    </RadixTabs.Trigger>
  );
}

export function TabsContent({ className, children, ...rest }: ComponentPropsWithoutRef<typeof RadixTabs.Content>) {
  return (
    <RadixTabs.Content className={cn("ssa-tabs__content", className)} {...rest}>
      {children}
    </RadixTabs.Content>
  );
}

export function TabRow({ children }: { children: ReactNode }) {
  return <TabsList>{children}</TabsList>;
}
