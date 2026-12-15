import Spinner from "../../../gui/Spinner";

export function GeneratingIndicator({
  text = "Generating",
  testId,
}: {
  text?: string;
  testId?: string;
}) {
  return (
    <div className="text-description flex items-center" data-testid={testId}>
      <Spinner />
      <span className="ml-1.5 text-xs">{text}</span>
    </div>
  );
}
