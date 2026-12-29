export const alphaLabel = (name: string) => `${name} (Alpha)`;

export function AlphaToolLabel({ name }: { name: string }) {
  return (
    <>
      {name} <span className="text-red-700 dark:text-red-300">(Alpha)</span>
    </>
  );
}
