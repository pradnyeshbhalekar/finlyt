// Something shared into Finlyt from another app arrives as finlyt://expo-sharing (expo-sharing
// swaps Android's share intent for that link); share.tsx picks it up. Every other link is left as
// it is: widgets (finlyt:///?compose=type) and notifications ("/receipt") are plain paths.
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    return path.includes("expo-sharing") ? "/share" : path;
  } catch {
    return "/";
  }
}
