export function containerPackaging(unit: string, volume: string, caseSize: string) {
  const containerMl = Number(volume);
  if (!Number.isFinite(containerMl) || containerMl <= 0) return { error: "Enter the volume of one bottle/container in ml." } as const;
  if (unit === "case") {
    const bottlesPerCase = Number(caseSize);
    if (!Number.isInteger(bottlesPerCase) || bottlesPerCase < 1) return { error: "Enter a whole number of containers per case." } as const;
    return { pack: `${bottlesPerCase} × ${containerMl}ml`, containerMl, bottlesPerCase };
  }
  return { pack: `${containerMl}ml each`, containerMl, bottlesPerCase: undefined };
}
