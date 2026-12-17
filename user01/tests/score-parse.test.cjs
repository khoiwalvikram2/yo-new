// The live score reply (getScoreClean: cricket, tennis, football) read into one shape. The parsers and these tests are
// ported from gw (grandwinn-user tests/scorecard, tennisScore, footballScore), where they were written against replies
// captured from the provider; only the view is new in user01 (owner 2026-12-17: a different scorecard look from gw).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./load-source.cjs');
const loadSource = loader({}, {});
// The sources run in their own vm realm; a copy of each result makes deepEqual compare values, not prototypes.
const load = source => Object.fromEntries(Object.entries(loadSource(source)).map(([name, value]) =>
  [name, typeof value === 'function' ? (...args) => structuredClone(value(...args)) : value]));

// ---------------------------------------------------------------- src/lib/scorecard.ts (from gw tests/scorecard.test.ts)
{
const { ballKind, battingInnings, chaseTarget, commentaryKind, inningsByTeam, inningsStarted, legalBalls, overInPlay, overRuns, parseScorecard, shortChase, shortOverLabel } = load('src/lib/scorecard.ts');
// The provider's reply for a live T20 chase, as the user captured it on 2026-10-13.
const t20 = {
    success: true,
    sport: 'cricket',
    data: {
        match: { team1: 'PAK', team2: 'SL', commentary: 'BALL CHALU', targetText: 'SL need 62 runs off 50 balls', partnership: '33 (22)', lastWicket: 'Sineth Jayawardena 38 (26)' },
        innings: [
            { team: 'PAK', innings: 1, score: '168/8', overs: '(20.0)' },
            { team: 'SL', innings: 1, score: '107/2', overs: '(11.4)' },
        ],
        rates: { crr: '8.4', rrr: '7.44' },
        overs: [
            { over: 'Over 12', balls: ['4', '1', '0', '1'] },
            { over: 'Over 11', balls: ['4', '1', '1', '1', '1', '2'] },
        ],
        batsmen: [
            { name: 'Kamindu Mendis', runs: '14', balls: '10', fours: '1', sixes: '0', strikeRate: '140' },
            { name: 'Kusal Mendis', runs: '49', balls: '32', fours: '6', sixes: '1', strikeRate: '153.13' },
        ],
        bowlers: [{ name: 'Salman Mirza', overs: '1.4', runs: '21', maidens: '0', wickets: '0', economy: '12.6' }],
    },
};
// The provider's reply for a live Test match, captured on the server on 2026-10-13
// (GET https://card.hr08bets.in/ap/getScoreClean?event_id=36155820).
const live = {
    success: true,
    sport: 'cricket',
    data: {
        match: { team1: 'BAN', team2: 'AFG', commentary: 'NO RUN', targetText: 'AFG need 168 runs to win', partnership: '30 (71)', lastWicket: 'Sediqullah Atal 111 (331)' },
        innings: [
            { team: 'BAN', innings: 1, score: '346/10', overs: '(92.3)' },
            { team: 'BAN', innings: 2, score: '372/7', overs: '(105.2)' },
            { team: 'AFG', innings: 1, score: '240/10', overs: '(89.1)' },
            { team: 'AFG', innings: 2, score: '311/7', overs: '(130.3)' },
        ],
        rates: { crr: '3.53', rrr: '2.38' },
        overs: [
            { over: 'Over 131', balls: ['0', '0', '0'] },
            { over: 'Over 130', balls: ['0', '0', '0', '0', '0', '0'] },
        ],
        batsmen: [
            { name: 'Qais Ahmad', runs: '24', balls: '42', fours: '3', sixes: '1', strikeRate: '57.14' },
            { name: 'Yamin Ahmadzai', runs: '11', balls: '66', fours: '2', sixes: '0', strikeRate: '16.67' },
        ],
        bowlers: [{ name: 'Mehidy Hasan Miraz', overs: '27.3', runs: '60', maidens: '7', wickets: '2', economy: '2.18' }],
    },
};
test('the live reply is read field by field', () => {
    const score = parseScorecard(live);
    assert.ok(score);
    assert.equal(score.team1, 'BAN');
    assert.equal(score.team2, 'AFG');
    assert.equal(score.commentary, 'NO RUN');
    assert.equal(score.targetText, 'AFG need 168 runs to win');
    assert.equal(score.partnership, '30 (71)');
    assert.equal(score.lastWicket, 'Sediqullah Atal 111 (331)');
    assert.equal(score.crr, '3.53');
    assert.equal(score.rrr, '2.38');
    // overs lose the provider's brackets
    assert.deepEqual(score.innings[3], { team: 'AFG', innings: 2, score: '311/7', overs: '130.3', crr: '' });
    assert.deepEqual(score.overs[0], { label: 'Over 131', balls: ['0', '0', '0'] });
    assert.deepEqual(score.batsmen[0], { name: 'Qais Ahmad', onStrike: false, runs: '24', balls: '42', fours: '3', sixes: '1', strikeRate: '57.14' });
    assert.deepEqual(score.bowlers, [{ name: 'Mehidy Hasan Miraz', overs: '27.3', maidens: '7', runs: '60', wickets: '2', economy: '2.18' }]);
});
test('innings are grouped per team, team1 first, first innings before second', () => {
    const score = parseScorecard(live);
    assert.deepEqual(inningsByTeam(score).map((row) => [row.team, row.innings.map((i) => i.score)]), [['BAN', ['346/10', '372/7']], ['AFG', ['240/10', '311/7']]]);
    // a side that has not batted yet still has its row
    const early = parseScorecard({ data: { match: { team1: 'IND', team2: 'AUS' }, innings: [{ team: 'AUS', innings: 1, score: '45/1', overs: '(6.2)' }] } });
    assert.deepEqual(inningsByTeam(early).map((row) => [row.team, row.innings.length]), [['IND', 0], ['AUS', 1]]);
});
test('missing or odd fields never break the scorecard', () => {
    const score = parseScorecard({ data: { match: { team1: 'IND', team2: 'AUS', commentary: null }, innings: 'soon', batsmen: [null, { runs: '4' }, { name: 'Kohli', runs: 12 }] } });
    assert.ok(score);
    assert.equal(score.commentary, '');
    assert.equal(score.crr, '');
    assert.deepEqual(score.innings, []);
    assert.deepEqual(score.overs, []);
    assert.deepEqual(score.bowlers, []);
    // a row without a name is dropped; a number is shown as text
    assert.deepEqual(score.batsmen, [{ name: 'Kohli', onStrike: false, runs: '12', balls: '', fours: '', sixes: '', strikeRate: '' }]);
});
test('another sport is not read as cricket', () => {
    const football = { success: true, sport: 'football', data: { match: { team1: 'Yokohama FC', team2: 'Urawa', score: '0-0', time: "3'", halfTime: '' } } };
    assert.equal(parseScorecard(football), null);
    assert.ok(parseScorecard({ ...football, sport: 'Cricket' }));
});
test('a reply with nothing to show is null', () => {
    for (const raw of [null, undefined, 'x', 42, [], {}, { success: true }, { data: null }, { data: [] }, { data: {} }, { data: { match: {}, innings: [] } }, { success: false, message: 'No score available' }]) {
        assert.equal(parseScorecard(raw), null, JSON.stringify(raw));
    }
});
test('ballKind tells wickets, boundaries, extras, dots and runs apart', () => {
    const cases = [
        ['W', 'wicket'], ['w', 'wicket'], ['1W', 'wicket'], ['OUT', 'wicket'],
        ['6', 'six'], ['4', 'four'],
        ['WD', 'extra'], ['wd', 'extra'], ['1wd', 'extra'], ['NB', 'extra'], ['2nb', 'extra'], ['LB', 'extra'], ['1lb', 'extra'], ['B', 'extra'], ['4b', 'extra'],
        ['0', 'dot'], ['.', 'dot'], ['', 'dot'],
        ['1', 'run'], ['2', 'run'], ['3', 'run'],
    ];
    for (const [ball, kind] of cases)
        assert.equal(ballKind(ball), kind, JSON.stringify(ball));
});
test('the live T20 reply is read the same way', () => {
    const score = parseScorecard(t20);
    assert.equal(score.commentary, 'BALL CHALU');
    assert.equal(score.targetText, 'SL need 62 runs off 50 balls');
    assert.deepEqual(score.innings, [
        { team: 'PAK', innings: 1, score: '168/8', overs: '20.0', crr: '' },
        { team: 'SL', innings: 1, score: '107/2', overs: '11.4', crr: '' },
    ]);
    assert.deepEqual(score.overs[0], { label: 'Over 12', balls: ['4', '1', '0', '1'] });
    assert.equal(score.batsmen[1].strikeRate, '153.13');
    assert.equal(score.bowlers[0].economy, '12.6');
});
test('battingInnings finds the innings in progress from the chase line', () => {
    assert.deepEqual(battingInnings(parseScorecard(t20)), { team: 'SL', innings: 1, score: '107/2', overs: '11.4', crr: '' });
    // a Test: the chasing side's latest innings, not its first
    assert.deepEqual(battingInnings(parseScorecard(live)), { team: 'AFG', innings: 2, score: '311/7', overs: '130.3', crr: '' });
});
test('battingInnings falls back to the newest over, and gives up rather than guess', () => {
    const withoutChase = (sample, match) => parseScorecard({ data: { ...sample.data, match } });
    // no chase line: "11.4" is the innings in Over 12
    assert.equal(battingInnings(withoutChase(t20, { team1: 'PAK', team2: 'SL' }))?.team, 'SL');
    // a result line names the winner, not the batting side
    assert.equal(battingInnings(withoutChase(t20, { team1: 'PAK', team2: 'SL', targetText: 'PAK won by 5 runs' }))?.team, 'SL');
    // first innings only
    const first = parseScorecard({ data: { match: { team1: 'IND', team2: 'AUS' }, innings: [{ team: 'AUS', innings: 1, score: '45/1', overs: '(6.2)' }] } });
    assert.equal(battingInnings(first)?.team, 'AUS');
    // two innings that both fit the newest over, and no chase line: unknown
    const tie = parseScorecard({ data: { match: { team1: 'IND', team2: 'AUS' }, overs: [{ over: 'Over 20', balls: ['1'] }], innings: [{ team: 'IND', innings: 1, score: '180/6', overs: '(20.0)' }, { team: 'AUS', innings: 1, score: '170/7', overs: '(19.1)' }] } });
    assert.equal(battingInnings(tie), null);
    // nothing to go on
    assert.equal(battingInnings(parseScorecard({ data: { match: { team1: 'IND', team2: 'AUS' } } })), null);
});
test('commentaryKind colours the last-ball line', () => {
    const cases = [
        ['WICKET', 'wicket'], ['OUT', 'wicket'], ['Bowled!', 'wicket'], ['NOT OUT', 'run'],
        ['SIX', 'six'], ['6 runs', 'six'], ['FOUR', 'four'], ['4 runs', 'four'],
        ['WIDE', 'extra'], ['NO BALL', 'extra'],
        ['NO RUN', 'run'], ['BALL CHALU', 'run'], ['1 RUN', 'run'], ['', 'run'],
    ];
    for (const [text, kind] of cases)
        assert.equal(commentaryKind(text), kind, JSON.stringify(text));
});
test('chaseTarget adds the runs still needed to the runs of the batting side', () => {
    const t20Score = parseScorecard(t20);
    assert.equal(chaseTarget(t20Score, battingInnings(t20Score)), 169); // 62 + 107, PAK made 168
    const testScore = parseScorecard(live);
    assert.equal(chaseTarget(testScore, battingInnings(testScore)), 479); // 168 + 311 = 346 + 372 - 240 + 1
    // no chase line, or no batting side known: no target
    const first = parseScorecard({ data: { match: { team1: 'IND', team2: 'AUS' }, innings: [{ team: 'AUS', innings: 1, score: '45/1', overs: '(6.2)' }] } });
    assert.equal(chaseTarget(first, battingInnings(first)), null);
    assert.equal(chaseTarget(t20Score, null), null);
});
test('shortChase keeps the chase line readable in a narrow card', () => {
    assert.equal(shortChase('SL need 62 runs off 50 balls'), 'SL need 62 off 50');
    assert.equal(shortChase('AFG need 168 runs to win'), 'AFG need 168 to win');
    assert.equal(shortChase('IND need 1 run from 1 ball'), 'IND need 1 from 1');
    assert.equal(shortChase('PAK won by 5 runs'), 'PAK won by 5 runs'); // not a chase: untouched
    assert.equal(shortChase(''), '');
});
test('over helpers: label, legal balls left to bowl, and runs off the over', () => {
    assert.equal(shortOverLabel('Over 12'), 'Ov 12');
    assert.equal(shortOverLabel('over 131'), 'Ov 131');
    assert.equal(legalBalls(['4', '1', '0', '1']), 4);
    assert.equal(legalBalls(['6', '1wd', '0', '2', '4', '1', 'nb']), 5); // wides and no-balls are bowled again
    assert.equal(legalBalls(['1', '1lb', '1b', 'W']), 4); // byes and leg byes are legal
    assert.equal(overRuns(['4', '1', '1', '1', '1', '2']), 10);
    assert.equal(overRuns(['0', 'W', '6', '.']), 6);
    assert.equal(overRuns(['1', '1wd']), null);
    assert.equal(overRuns([]), 0);
});
// The provider's shorter reply, for a women's T20 in its first innings, captured on the server on
// 2026-10-14 (event_id=36186905): a run rate per innings, recentBalls instead of overs, batters as
// "38 (33)" with the striker marked "*", and the side waiting to bat listed at "0/0 (0.0)".
const firstInnings = {
    success: true,
    sport: 'cricket',
    data: {
        match: { team1: 'AS W', team2: 'HH W', commentary: 'SINGLE' },
        innings: [
            { team: 'AS W', score: '104/3', overs: '(13.5)', crr: '7.52' },
            { team: 'HH W', score: '0/0', overs: '(0.0)', crr: '0' },
        ],
        recentBalls: ['4', '1', 'wd', '1', '0', '1'],
        batsmen: [{ name: '*Eleanor Larosa', score: '38 (33)' }, { name: 'Bridget Patterson', score: '7 (8)' }],
    },
};
test('a first innings: the side at 0/0 has not started, so the other one is batting', () => {
    const score = parseScorecard(firstInnings);
    assert.deepEqual(score.innings.map(inningsStarted), [true, false]);
    assert.equal(battingInnings(score)?.team, 'AS W');
    // a side off the mark, or with balls bowled, has started
    assert.equal(inningsStarted({ team: 'X', innings: 1, score: '0/1', overs: '0.3', crr: '' }), true);
    assert.equal(inningsStarted({ team: 'X', innings: 1, score: '4/0', overs: '', crr: '' }), true);
});
test('the strike marker comes off the name', () => {
    const score = parseScorecard(firstInnings);
    assert.deepEqual(score.batsmen.map((b) => [b.name, b.onStrike]), [['Eleanor Larosa', true], ['Bridget Patterson', false]]);
    assert.equal(parseScorecard({ data: { batsmen: [{ name: 'Larosa*' }] } }).batsmen[0].onStrike, true);
    // a bare "*" is no batter
    assert.deepEqual(parseScorecard({ data: { match: { team1: 'A' }, batsmen: [{ name: '*' }] } }).batsmen, []);
});
test('the shorter reply is read into the same scorecard', () => {
    const score = parseScorecard(firstInnings);
    assert.deepEqual(score.innings[0], { team: 'AS W', innings: null, score: '104/3', overs: '13.5', crr: '7.52' });
    assert.deepEqual(score.recentBalls, ['4', '1', 'wd', '1', '0', '1']);
    assert.deepEqual(score.overs, []);
    // "38 (33)" is runs and balls; the strike rate follows from them
    assert.deepEqual(score.batsmen[0], { name: 'Eleanor Larosa', onStrike: true, runs: '38', balls: '33', fours: '', sixes: '', strikeRate: '115.15' });
    assert.deepEqual(score.batsmen[1], { name: 'Bridget Patterson', onStrike: false, runs: '7', balls: '8', fours: '', sixes: '', strikeRate: '87.5' });
    assert.equal(battingInnings(score)?.crr, '7.52');
});
test('overInPlay: the newest over of the full reply, or recentBalls when they fit the batting overs', () => {
    assert.deepEqual(overInPlay(parseScorecard(t20), null), { label: 'Over 12', balls: ['4', '1', '0', '1'], current: true });
    // 13.5 overs: five legal balls (the wide is bowled again) are Over 14, one ball to come
    const short = parseScorecard(firstInnings);
    assert.deepEqual(overInPlay(short, battingInnings(short)), { label: 'Over 14', balls: ['4', '1', 'wd', '1', '0', '1'], current: true });
    const at = (overs, recent) => {
        const score = parseScorecard({ ...firstInnings, data: { ...firstInnings.data, recentBalls: recent } });
        return overInPlay(score, { team: 'AS W', innings: null, score: '1/0', overs, crr: '' });
    };
    // a finished over: six legal balls at 14.0
    assert.equal(at('14.0', ['1', '1', '1', '1', '1', '1'])?.label, 'Over 14');
    // balls that run back into the last over are only the latest balls
    assert.deepEqual(at('13.2', ['1', '1', '1', '1', '1', '1']), { label: 'Recent', balls: ['1', '1', '1', '1', '1', '1'], current: false });
    assert.equal(at('', ['1'])?.label, 'Recent');
    assert.equal(overInPlay(parseScorecard({ data: { match: { team1: 'A' } } }), null), null);
});
}

// ---------------------------------------------------------------- src/lib/tennisScore.ts (from gw tests/tennisScore.test.ts)
{
const { parseTennisScore, setWinner, surname } = load('src/lib/tennisScore.ts');
// The provider's tennis reply, captured on the server on 2026-10-14 (event_id=36182737).
const live = {
    success: true,
    sport: 'tennis',
    setInfo: { currentSet: 'Set 1', setLabels: ['1'], pointLabel: 'POINT', player1Points: '15', player2Points: '15' },
    players: [
        { name: 'Casper Ruud', serving: false, sets: ['5'] },
        { name: 'Felix Auger-Aliassime', serving: true, sets: ['2'] },
    ],
};
test('the live tennis reply is read field by field', () => {
    assert.deepEqual(parseTennisScore(live), {
        currentSet: 'Set 1',
        setLabels: ['1'],
        pointLabel: 'POINT',
        players: [
            { name: 'Casper Ruud', serving: false, sets: ['5'], points: '15' },
            { name: 'Felix Auger-Aliassime', serving: true, sets: ['2'], points: '15' },
        ],
    });
});
test('a set without its label gets its number, and missing fields never break the score', () => {
    const score = parseTennisScore({ players: [{ name: 'A', sets: ['6', 3] }, { name: 'B', serving: 'yes', sets: ['4', '2'] }] });
    assert.deepEqual(score.setLabels, ['1', '2']);
    assert.deepEqual(score.players[0], { name: 'A', serving: false, sets: ['6', '3'], points: '' });
    assert.equal(score.players[1].serving, false);
    assert.equal(score.currentSet, '');
});
test('anything but two named players is not a tennis score', () => {
    const cricket = { success: true, sport: 'cricket', data: { match: { team1: 'AS W', team2: 'HH W' } } };
    for (const raw of [null, 'x', [], {}, cricket, { success: false, message: 'No score available' }, { players: [{ name: 'A' }] }, { players: [{ name: 'A' }, { sets: ['1'] }] }]) {
        assert.equal(parseTennisScore(raw), null, JSON.stringify(raw));
    }
});
test('setWinner names who took each finished set, never the set in play', () => {
    const score = parseTennisScore({ setInfo: { setLabels: ['1', '2', '3'] }, players: [{ name: 'A', sets: ['6', '4', '2'] }, { name: 'B', sets: ['3', '6', '1'] }] });
    assert.deepEqual([0, 1, 2].map((index) => setWinner(score, index)), [0, 1, null]);
    assert.equal(setWinner(parseTennisScore(live), 0), null);
});
test('surname keeps the last name only', () => {
    assert.equal(surname('Felix Auger-Aliassime'), 'Auger-Aliassime');
    assert.equal(surname('Ruud'), 'Ruud');
});
}

// ---------------------------------------------------------------- src/lib/footballScore.ts (from gw tests/footballScore.test.ts)
{
const { goalFor, parseFootballScore, readGoals } = load('src/lib/footballScore.ts');
// The provider's football reply, captured on the server on 2026-10-14 (event_id=36187776).
const live = { success: true, sport: 'football', data: { match: { team1: 'Yokohama FC', team2: 'Urawa', score: '0-0', time: "3'", halfTime: '' } } };
test('the live football reply is read field by field', () => {
    assert.deepEqual(parseFootballScore(live), { team1: 'Yokohama FC', team2: 'Urawa', score: '0-0', goals: [0, 0], time: "3'", halfTime: '' });
});
test('an odd score line is kept as text, without goals', () => {
    const score = parseFootballScore({ ...live, data: { match: { ...live.data.match, score: 'P-P', halfTime: '1-0' } } });
    assert.equal(score.score, 'P-P');
    assert.equal(score.goals, null);
    assert.equal(score.halfTime, '1-0');
    assert.deepEqual(readGoals('2 : 1'), [2, 1]);
});
test('anything but a football reply with both teams is not a football score', () => {
    const cricket = { success: true, sport: 'cricket', data: { match: { team1: 'AS W', team2: 'HH W' } } };
    for (const raw of [null, 'x', {}, cricket, { sport: 'football' }, { sport: 'football', data: { match: { team1: 'A' } } }, { success: false, message: 'No score available' }]) {
        assert.equal(parseFootballScore(raw), null, JSON.stringify(raw));
    }
    assert.ok(parseFootballScore({ ...live, sport: 'Soccer' }));
});
test('goalFor names the team that just scored', () => {
    assert.equal(goalFor('0-0', '1-0'), 0);
    assert.equal(goalFor('1-0', '1-1'), 1);
    assert.equal(goalFor('1-1', '1-1'), null);
    // both changed (a missed poll, or another match): no goal to show
    assert.equal(goalFor('0-0', '1-1'), null);
    assert.equal(goalFor('', '1-0'), null);
    // a corrected score going down is no goal
    assert.equal(goalFor('2-0', '1-0'), null);
});
}
