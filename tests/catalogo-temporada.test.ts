import assert from 'node:assert/strict';
import {test} from 'node:test';
import {temporadaCatalogo, inicioTemporada, finTemporada} from '../src/lib/catalogo-temporada';
test('la mención del año se retira en Bogotá, solo en dos mercados y sin renovar la fecha',()=>{
  assert.equal(temporadaCatalogo('co','Colombia',inicioTemporada-1),null);
  assert.match(temporadaCatalogo('co','Colombia',inicioTemporada)!.descripcion,/Colombia.*2027/);
  assert.match(temporadaCatalogo('mx','México',finTemporada-1)!.entrada,/2027/);
  assert.equal(temporadaCatalogo('co','Colombia',Date.parse('2027-03-01T05:00:00Z')),null);
  assert.equal(temporadaCatalogo('ar','Argentina',inicioTemporada),null);
});
