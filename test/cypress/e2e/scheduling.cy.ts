// The Schedules page (#463, #512): the range card for today.
const rangeCard = () => cy.get('section[aria-labelledby="range-card"]');

/** The Open (0) or Closed (1) choice of the range card. */
const availability = (open: boolean) =>
  rangeCard().find('input[name="range-available"]').eq(open ? 0 : 1);

function saveRangeCard() {
  rangeCard().contains('button', 'Save').click();
  rangeCard().contains('Saved').should('be.visible');
}

function setRange(open: boolean) {
  availability(open).then(($radio) => {
    if (!$radio.prop('checked')) {
      // The radio is visually hidden behind its label.
      cy.wrap($radio).check({ force: true });
      saveRangeCard();
    }
  });
  availability(open).should('be.checked');
}

describe('Basic scheduling test suite', () => {
  beforeEach(() => {
    cy.visit('/');
    cy.contains('EN').click();
    cy.login('superuser');
    cy.contains('Menu').click();
    cy.contains('Schedules').click();
    cy.contains('h1', 'Schedules').should('be.visible');
  });

  it('Open the range', () => {
    setRange(true);
  });

  it('Close the range', () => {
    setRange(false);
  });

  it('Set range officer', () => {
    setRange(true);
    // Choose the officer from no officer, so the save always changes it.
    rangeCard()
      .find('select')
      .then(($select) => {
        if ($select.val() !== '') {
          cy.wrap($select).select('No range officer');
          saveRangeCard();
        }
      });
    rangeCard().find('select').select('DevAssociation');
    saveRangeCard();
    rangeCard()
      .find('select option:selected')
      .should('have.text', 'DevAssociation');
  });
});
