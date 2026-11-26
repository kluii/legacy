// Adds jest-dom matchers (toBeInTheDocument etc.) to vitest globals.
import '@testing-library/jest-dom/vitest';

// jsdom does not implement scrollIntoView, and Radix's Select calls it when it
// opens or highlights an item. Without this stub the select "works" but throws
// an unhandled error mid-test, which can leave the component half-updated and
// make a filtering assertion fail for a reason unrelated to the filter.
if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = function scrollIntoView() {};
}

// Radix also reads these on popper positioning; jsdom reports zeroes, which is
// fine, but the methods must exist.
if (!Element.prototype.hasPointerCapture) {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
}
