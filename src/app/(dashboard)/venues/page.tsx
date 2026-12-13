import { getVenues } from './actions';
import NewVenueForm from './NewVenueForm';
import VenueList from './VenueList';

export const dynamic = 'force-dynamic';

export default async function VenuesPage() {
  const list = await getVenues();

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold">Venues</h1>
        <p className="text-sm text-gray-500 mt-1 max-w-3xl">
          The places meets are held: a track facility, a cross country park, or both. A venue holds its facility records,
          its courses, and the meet series that come back to it each year.
        </p>
      </div>

      <NewVenueForm />
      <VenueList venues={list} />
    </div>
  );
}
