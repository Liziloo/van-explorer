    assert.ok(row.username.startsWith('carol'));
  });

  it('accepts Authentik proxy outpost headers (X-authentik-username / X-authentik-groups)', async () => {
    const countBefore = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;

    const res = await me({
      'X-authentik-username': 'alice',
      'X-authentik-groups': 'parents',
    });

    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.role, 'parent');
    assert.equal(res.body.username, 'alice');

    const row = db
      .prepare('SELECT * FROM users WHERE external_id = ?')
      .get('alice');
    assert.ok(row, 'row with external_id alice exists');
    assert.equal(row.role, 'parent');

    // No second alice user should have been created.
    const countAfter = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
    assert.equal(countAfter, countBefore, 'user count unchanged');
  });