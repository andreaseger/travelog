import { createContext } from "react";

/**
 * The map pane of the page, for what covers the map for a while with the list and the details still
 * there, such as a Document. Null where there is no map, or no room beside the details.
 */
export const MapPlace = createContext<HTMLElement | null>(null);
