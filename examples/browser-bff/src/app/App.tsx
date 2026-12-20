import { CoreAdmin, Resource } from 'ra-core';
import { BrowserBindingKeys, type BrowserContainer } from './application';
import { NoteList, NoteScreen } from './notes';

/** The data provider is read from the container - see `application.ts`. */
export const App = (opts: { container: BrowserContainer }) => {
  const { container } = opts;

  return (
    <CoreAdmin
      dataProvider={container.get({ key: BrowserBindingKeys.DATA_PROVIDER })}
      dashboard={NoteScreen}
    >
      <Resource name="notes" list={NoteList} />
    </CoreAdmin>
  );
};
