const PROMPTS = ['Did I take my morning pills?', "What's happening today?", 'When is Anna coming over?'];

interface Props {
  onPick: (prompt: string) => void;
}

/** One-tap questions that go through exactly the same path as a spoken one. */
export function PromptPills({ onPick }: Props) {
  return (
    <ul className="pills" aria-label="Questions you can tap">
      {PROMPTS.map((prompt) => (
        <li key={prompt}>
          <button type="button" className="pill" onClick={() => onPick(prompt)}>
            {prompt}
          </button>
        </li>
      ))}
    </ul>
  );
}
