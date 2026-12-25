import { Moon, Sun } from "lucide-react";
import { useState } from "react";
import { savePrefs } from "@/lib/prefs";
import { Button } from "./ui/button";

export function ThemeToggle({ toDark, toLight }: { toDark: string; toLight: string }) {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  const label = dark ? toLight : toDark;
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      onClick={() => {
        document.documentElement.classList.toggle("dark", !dark);
        savePrefs({ theme: dark ? "light" : "dark" });
        setDark(!dark);
      }}
    >
      {dark ? <Sun /> : <Moon />}
    </Button>
  );
}
