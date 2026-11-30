import { router, useLocalSearchParams } from 'expo-router';
import { MedicineLookup } from '../components/MedicineLookup';

/** Scan or search a medicine. With ?boxId=, the chosen medicine goes on to that box's schedule. */
export default function Lookup() {
  const { boxId } = useLocalSearchParams<{ boxId?: string }>();
  return (
    <MedicineLookup
      onClose={() => router.back()}
      useLabel="Use for this box"
      onUse={
        boxId
          ? (r) =>
              router.replace({
                pathname: '/box/[id]/schedule',
                params: { id: boxId, setId: r.setId, matchedBy: r.matchedBy, ndc: r.ndc ?? '' },
              })
          : undefined
      }
    />
  );
}
